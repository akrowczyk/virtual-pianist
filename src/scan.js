import { importScore } from './import.js'

const el = (id) => document.getElementById(id)
export const printed = (file) => /\.(pdf|png|jpe?g|heic|webp|tiff?)$/i.test(file.name)
const helper = 'http://127.0.0.1:48173/recognize'
const startHelp =
  'Open “Open Piano.command” in the piano folder, then import this scan in the local player. MusicXML and MIDI also work without the helper.'

async function readScan(file, kind, pages, signal, update) {
  let response
  try {
    response = await fetch(helper, {
      method: 'POST',
      headers: { 'X-Piano-Scan': kind, 'X-Piano-Pages': pages },
      body: file,
      signal,
      redirect: 'error',
      credentials: 'omit',
    })
  } catch (e) {
    if (signal.aborted) throw e
    throw new Error(startHelp)
  }
  if (!response.ok)
    throw new Error(
      response.status === 409
        ? 'Another scan is running. Please try again when it finishes.'
        : startHelp,
    )
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    const lines = (pending + value).split('\n')
    pending = lines.pop()
    for (const line of lines) {
      const packet = JSON.parse(line)
      if (packet.error) throw new Error(packet.error)
      if (packet.message) update(packet.message)
      if (packet.scores) return packet.scores
    }
  }
  throw new Error('The local recognition service stopped. Reopen the piano launcher and try again.')
}

export async function scan(file) {
  const modal = el('scan'),
    form = el('scanForm'),
    pages = el('pages'),
    submit = el('scanStart')
  const kind = file.name.split('.').at(-1).toLowerCase()
  if (file.size > 48 * 1024 * 1024) throw new Error('Choose a PDF or photo under 48 MB.')
  if (file.size < 16) throw new Error('This scan is incomplete. Choose a complete PDF or photo.')
  form.reset()
  el('scanName').textContent = file.name
  el('pageField').hidden = kind !== 'pdf'
  el('scanTip').textContent =
    kind === 'pdf'
      ? 'Skip covers and blank pages. Choose up to 24 pages at once.'
      : 'Use a clear, straight photo with the whole page in view.'
  el('scanStep').textContent = 'Recognition runs on this Mac.'
  modal.classList.remove('busy')
  submit.disabled = false
  pages.disabled = false
  const control = new AbortController()
  modal.showModal()
  return new Promise((resolve, reject) => {
    modal.oncancel = (event) => {
      event.preventDefault()
      el('scanCancel').click()
    }
    el('scanCancel').onclick = () => {
      control.abort()
      modal.close()
      resolve([])
    }
    form.onsubmit = async (e) => {
      e.preventDefault()
      if (submit.disabled) return
      const range = kind === 'pdf' ? pages.value.replace(/\s+/g, '').replace(/[–—]/g, '-') : ''
      if (range && !/^\d+(-\d+)?$/.test(range)) {
        el('scanStep').textContent = 'Enter one page, a range like 2–4, or leave it blank.'
        pages.focus()
        return
      }
      submit.disabled = true
      pages.disabled = true
      modal.classList.add('busy')
      const update = (s) => (el('scanStep').textContent = s)
      update('Preparing score')
      try {
        const scores = await readScan(file, kind, range, control.signal, update)
        const pieces = []
        for (const [i, base64] of scores.entries()) {
          const title =
            file.name.replace(/\.[^.]+$/, '') + (scores.length > 1 ? ' · ' + (i + 1) : '')
          const mxl = new File(
            [Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))],
            title + '.mxl',
            { type: 'application/vnd.recordare.musicxml' },
          )
          const piece = await importScore(mxl)
          piece.title = title
          piece.scan = mxl
          pieces.push(piece)
        }
        resolve(pieces)
      } catch (error) {
        if (!control.signal.aborted) reject(error)
      } finally {
        if (!control.signal.aborted) modal.close()
      }
    }
  })
}

export function saveScore(file) {
  if (!file) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
