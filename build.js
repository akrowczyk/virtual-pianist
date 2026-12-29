import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'
const bundle = await build({
  entryPoints: ['src/app.js'],
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2020',
})
const licenses = ['fflate/LICENSE', 'midi-file/LICENSE.md']
  .map((path) => readFileSync('node_modules/' + path, 'utf8'))
  .join('\n')
const page = readFileSync('src/page.html', 'utf8')
  .replace('/* style */', () => readFileSync('src/style.css', 'utf8'))
  .replace('/* bundle */', () => '/*!\n' + licenses + '\n*/\n' + bundle.outputFiles[0].text)
writeFileSync('index.html', page)
