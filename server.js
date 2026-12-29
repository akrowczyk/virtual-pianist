import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { recognize, ScanError, maxSize } from './recognize.js'

const host = '127.0.0.1',
  port = 48173,
  url = 'http://' + host + ':' + port
const open = () => spawn('open', [url], { stdio: 'ignore' })
let busy = false
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  const stop = (status, text) => {
    res.writeHead(status)
    res.end(text)
  }
  if (req.headers.host !== host + ':' + port) return stop(403, 'Local access only')
  if (req.method === 'GET' && req.url === '/health') return res.end('piano-local')
  if (req.method === 'GET' && ['/', '/index.html'].includes(req.url)) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    return res.end(await readFile(new URL('./index.html', import.meta.url)))
  }
  if (req.url !== '/recognize') return stop(404, 'Not found')
  const origin = req.headers.origin
  if (origin && origin !== url && origin !== 'null') return stop(403, 'Local access only')
  // Also support a local copy opened directly from Finder.
  if (origin === 'null') res.setHeader('Access-Control-Allow-Origin', 'null')
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Piano-Scan, X-Piano-Pages')
    res.setHeader('Access-Control-Allow-Methods', 'POST')
    return stop(204)
  }
  const kind = req.headers['x-piano-scan']
  if (req.method !== 'POST' || !kind) return stop(400, 'Expected a score')
  if (busy) return stop(409, 'Another score is being read. Please wait for it to finish.')
  if (Number(req.headers['content-length']) > maxSize)
    return stop(413, 'Choose a score smaller than 48 MB.')
  busy = true
  const cancel = new AbortController()
  res.once('close', () => cancel.abort())
  const send = (obj) => {
    if (!res.destroyed) res.write(JSON.stringify(obj) + '\n')
  }
  res.setHeader('Content-Type', 'application/x-ndjson')
  try {
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > maxSize) throw new ScanError('Choose a score smaller than 48 MB.')
      chunks.push(chunk)
    }
    send({ message: 'Preparing score' })
    const scores = await recognize(
      Buffer.concat(chunks),
      kind,
      req.headers['x-piano-pages'],
      cancel.signal,
      (message) => send({ message }),
    )
    send({ scores: scores.map((data) => data.toString('base64')) })
  } catch (err) {
    send({
      error:
        err instanceof ScanError
          ? err.message
          : 'Unable to process this scan. Try a smaller file or page range.',
    })
  } finally {
    busy = false
    res.end()
  }
})
server.on('error', async (err) => {
  if (err.code === 'EADDRINUSE' && process.argv.includes('--open')) {
    const response = await fetch(url + '/health', { redirect: 'error' })
    if ((await response.text()) === 'piano-local') {
      open()
      return
    }
  }
  throw err
})
server.listen(port, host, () => {
  console.log('Piano is ready at ' + url + '  •  Keep this window open for PDF and photo import.')
  if (process.argv.includes('--open')) open()
})
