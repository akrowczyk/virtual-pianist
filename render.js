// Offline video export using the same synthesis, motion and lighting as the player.
import { chromium } from 'playwright-core'
import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse, resolve } from 'node:path'
import { pieces } from './src/score.js'
const args = process.argv.slice(2)
const high = args.includes('--4k')
const source = args.find((arg) => arg !== '--4k') ?? '0'
const input = /^\d+$/.test(source) ? null : resolve(source)
const index = input ? 0 : Number(source)
if (!pieces[index]) throw new Error('Choose a piece number between 0 and ' + (pieces.length - 1))
const fps = 30
const size = high ? { width: 3840, height: 2160 } : { width: 1920, height: 1080 }
const stem = (input ? parse(input).name + ' - Piano' : pieces[index].title) + (high ? ' - 4K' : '')
let out = resolve(stem + '.mp4')
for (let i = 2; input && existsSync(out); i++) out = resolve(stem + ' (' + i + ').mp4')
const dir = mkdtempSync(join(tmpdir(), 'concert-'))
const track = join(dir, 'audio.f32')
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })
try {
  const page = await browser.newPage({ viewport: size })
  page.on('console', (m) => console.log(m.text()))
  const code = await build({
    stdin: {
      contents: `
  import {pieces} from './src/score.js'
  import {Piano,ready} from './src/piano.js'
  import {Stage} from './src/stage.js'
  import {perform} from './src/performance.js'
  import {importScore} from './src/import.js'
  const stage=new Stage()
  let piece=pieces[${index}]
  window.loadFile=async()=>{
    const file=document.querySelector('input').files[0]
    if(file)piece=await importScore(file)
    for (const warning of piece.warnings||[]) console.warn(warning)
    piece=perform(piece)
    return piece.duration
  }
  if(!stage.showHands)throw new Error('WebGL 2 is required for hand animation')
  const {w,h,line,rail}=stage,c=stage.c
  window.frame=t=>{
   stage.frame(piece,t,t,[])
   c.drawImage(stage.hands.canvas,0,line+rail,w,h-line-rail)
   if(piece.duration-t<1.5){
    c.fillStyle='rgba(0,0,0,'+(1-(piece.duration-t)/1.5)+')'
    c.fillRect(0,0,w,h)
   }
   return stage.canvas.toDataURL('image/jpeg',.96).split(',')[1]
  }
  window.soundtrack=async()=>{
   await ready
   const ctx=new OfflineAudioContext(2,Math.ceil(44100*piece.duration),44100)
   const piano=new Piano(ctx,ctx.destination)
   piano.volume(.91)
   for(const e of piece.events)piano.play(e,e.at)
   const buf=await ctx.startRendering(),left=buf.getChannelData(0),right=buf.getChannelData(1)
   const out=new Float32Array(2*buf.length)
   for(let i=0;i<buf.length;i++){out[i*2]=left[i];out[i*2+1]=right[i]}
   const bytes=new Uint8Array(out.buffer)
   for(let start=0;start<bytes.length;start+=524288){
    const parts=[]
    for(let k=start;k<start+524288;k+=16384)parts.push(String.fromCharCode(...bytes.subarray(k,k+16384)))
    await window.sendPCM(btoa(parts.join('')))
   }
  }
 `,
      resolveDir: import.meta.dirname,
    },
    bundle: true,
    write: false,
  })
  await page.setContent(
    '<style>*{margin:0}canvas{position:absolute;width:100%;height:100%}</style><canvas id="scene"></canvas><canvas id="hands"></canvas><input type="file" hidden>',
  )
  await page.exposeFunction('sendPCM', (bytes) =>
    appendFileSync(track, Buffer.from(bytes, 'base64')),
  )
  await page.addScriptTag({ content: code.outputFiles[0].text })
  if (input) await page.setInputFiles('input', input)
  const duration = await page.evaluate(() => window.loadFile())
  await page.evaluate(() => window.soundtrack())
  const encode = spawn(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'image2pipe',
      '-framerate',
      String(fps),
      '-vcodec',
      'mjpeg',
      '-i',
      'pipe:0',
      '-f',
      'f32le',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-i',
      track,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '16',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '256k',
      '-movflags',
      '+faststart',
      out,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  )
  const done = once(encode, 'close')
  for (let i = 0; i < duration * fps; i++) {
    const jpeg = Buffer.from(await page.evaluate((t) => window.frame(t), i / fps), 'base64')
    if (i === fps) writeFileSync(join(dir, 'sample.jpg'), jpeg)
    if (!encode.stdin.write(jpeg)) await once(encode.stdin, 'drain')
    if (i % (fps * 10) === 0) console.log('Rendered', i / fps, 'seconds', dir)
  }
  encode.stdin.end()
  if ((await done)[0] !== 0) throw new Error('Video encoding failed')
  console.log(out)
} finally {
  await browser.close()
  rmSync(dir, { recursive: true, force: true })
}
