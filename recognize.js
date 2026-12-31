// Local optical music recognition. Each run gets a fresh Java home, cache
// and output folder so scores and recognition logs do not survive the job.
import { mkdtemp, readFile, writeFile, mkdir, rm, readdir, symlink } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { PDFDocument } from 'pdf-lib'
import { graphicCover, hasMusicFont, staffLayout, stripFingerings } from './score-pdf.js'
import { reconcile } from './reconcile.js'
import { checkScanTiming } from './scan-timing.js'
const run = promisify(execFile)
const local = join(import.meta.dirname, '.tools')
const engine =
  process.env.AUDIVERIS ||
  [local, '/Applications']
    .map((base) => join(base, 'Audiveris.app/Contents/MacOS/Audiveris'))
    .find((p) => existsSync(p))
const langs = join(local, 'tessdata')
export const maxSize = 48 * 1024 * 1024
export class ScanError extends Error {}

async function selectPdf(bytes, pages, progress) {
  let doc
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false })
  } catch {
    throw new ScanError('Open an unlocked PDF with readable pages.')
  }
  const count = doc.getPageCount()
  let start = 1,
    end = count
  if (pages) {
    const range = pages.match(/^(\d+)(?:-(\d+))?$/)
    if (!range) throw new ScanError('Enter a page number or range, such as 2–4.')
    start = Number(range[1])
    end = Number(range[2] || range[1])
  }
  if (!start || start > end || end > count)
    throw new ScanError(
      'This PDF has ' + count + (count === 1 ? ' page.' : ' pages.') + ' Check the page range.',
    )
  if (end - start >= 24) throw new ScanError('Choose up to 24 pages at a time.')
  const output = await PDFDocument.create()
  // Print-to-PDF can append empty sheets that interrupt recognition of the whole job.
  const selected = Array.from({ length: end - start + 1 }, (_, i) => start + i - 1).filter((i) => {
    const content = doc.getPage(i).node.Contents()
    return content && content.getContentsSize?.() !== 0 && content.size?.() !== 0
  })
  if (!selected.length)
    throw new ScanError('The selected pages are empty. Choose pages with music.')
  // A graphic cover in front of a typeset score can make Audiveris reject
  // the entire job. Always respect an explicit selection and mixed scans.
  if (
    !pages &&
    selected.length > 1 &&
    graphicCover(doc.getPage(selected[0])) &&
    selected.slice(1).every((i) => hasMusicFont(doc.getPage(i)))
  ) {
    selected.shift()
    progress('Skipping cover page')
  }
  const layouts = []
  let removed = 0
  for (const p of await output.copyPages(doc, selected)) {
    output.addPage(p)
    removed += stripFingerings(p)
    layouts.push(staffLayout(p))
  }
  if (removed) progress('Separating finger numbers from rhythms')
  return { data: await output.save(), count: selected.length, layouts }
}

function transcribe(input, dir, count, signal, progress) {
  return new Promise((ok, fail) => {
    const child = spawn(engine, ['-batch', '-export', '-output', dir, '--', input], {
      cwd: dir,
      env: {
        ...process.env,
        HOME: dir,
        TMPDIR: dir,
        JAVA_TOOL_OPTIONS: '-Xmx2048m -Djava.awt.headless=true',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let timeout = false,
      page = 0,
      buffer = ''
    const abort = () => child.kill('SIGKILL')
    const timer = setTimeout(
      () => {
        timeout = true
        abort()
      },
      90000 + count * 100000,
    )
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    const ondata = (chunk) => {
      const lines = (buffer + chunk).split('\n')
      buffer = lines.pop().slice(-2048)
      for (const line of lines) {
        const step = line.match(/StepMonitoring\s+\d+\s+\|\s+(\w+)/)?.[1]
        if (step === 'LOAD') page++
        const message = {
          LOAD: 'Reading page',
          GRID: 'Finding staves',
          HEADS: 'Reading notes',
          TEXTS: 'Reading markings',
          RHYTHMS: 'Checking rhythm',
          PAGE: 'Assembling score',
        }[step]
        if (message) progress(message + (count > 1 ? ' · ' + page + ' of ' + count : ''))
      }
    }
    child.stdout.on('data', ondata)
    child.stderr.on('data', ondata)
    child.on('error', () => fail(new ScanError('The local Audiveris application could not start.')))
    child.on('close', (code) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      if (timeout) return fail(new ScanError('Recognition timed out. Try a smaller page range.'))
      if (code !== 0)
        return fail(
          new ScanError(
            'Could not read all pages. Exclude covers and blank pages, or try a clearer, straight photo of one printed page.',
          ),
        )
      ok()
    })
  })
}
export async function recognize(bytes, kind, pages = '', signal, progress = () => {}) {
  if (!engine) throw new ScanError('Install Audiveris in Applications to read sheet music.')
  if (bytes.length > maxSize) throw new ScanError('Choose a file smaller than 48 MB.')
  const dir = await mkdtemp(join(tmpdir(), 'piano-scan-'))
  try {
    const config = join(dir, 'Library/Application Support/AudiverisLtd/audiveris')
    await mkdir(config, { recursive: true })
    if (existsSync(langs)) await symlink(langs, join(config, 'tessdata'))
    let input,
      layouts,
      count = 1
    if (kind === 'pdf') {
      const pdf = await selectPdf(bytes, pages, progress)
      input = join(dir, 'score.pdf')
      count = pdf.count
      layouts = pdf.layouts
      await writeFile(input, pdf.data)
    } else {
      if (!/^(png|jpe?g|heic|webp|tiff?)$/.test(kind))
        throw new ScanError('Choose a PDF or an image of a printed score.')
      const photo = join(dir, 'photo.' + kind)
      input = join(dir, 'score.png')
      await writeFile(photo, bytes)
      try {
        await run('/usr/bin/sips', ['-Z', '3400', '-s', 'format', 'png', photo, '--out', input], {
          signal,
          timeout: 30000,
        })
      } catch {
        throw new ScanError('Could not open the photo. Try a JPEG or PNG.')
      }
    }
    await transcribe(input, dir, count, signal, progress)
    const files = (await readdir(dir))
      .filter((f) => f.endsWith('.mxl'))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    if (!files.length) throw new ScanError('No printed notes found. Try a straight, well-lit scan.')
    const scores = await Promise.all(files.map((f) => readFile(resolve(dir, f))))
    if (layouts?.length && layouts.every((p) => !p?.length)) {
      try {
        const project = await readFile(join(dir, 'score.omr')).catch(() => null)
        return checkScanTiming(scores, project, progress)
      } catch {
        progress('Using the original optical reading')
      }
    }
    if (layouts && scores.length === 1) {
      try {
        scores[0] = reconcile(scores[0], layouts, progress)
      } catch {
        progress('Using the original optical reading')
      }
    }
    return scores
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
