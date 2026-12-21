import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {draw} from './plot.mjs'
const [wasm,ghostty,out,frontend] = process.argv.slice(2)
const read = path => fs.readFileSync(path,'utf8')
const md = read('README.md')
const reference = read('pi_reference.txt').trim()
const opening = md.split('\n\n')[1]
const example = md.split('```console\n')[1].split('\n```')[0]
const html = input => execFileSync('pandoc',['-f','gfm','-t','html5','--wrap=none','--syntax-highlighting=none'],{input,encoding:'utf8'})
const section = name => {
  const matches = md.split(/^## /m).filter(s=>s.startsWith(name+'\n'))
  if(matches.length!==1) throw Error(name)
  return html('## '+matches[0]).replace(/<colgroup>[^]*?<\/colgroup>/,'')
}
const escape = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;')
const inline = name => read('web/'+name+'.mjs').replace('export function','function')
const plot = draw(reference.slice(2,52))
const parts = {
  URL:'https://pmarreck.github.io/llvm-pi',
  DESCRIPTION:'Compute up to 1,000,000 decimal places of π locally, check every digit and explore the LLVM binary split.',
  ALT:'llvm-pi and a circular path connecting the first 50 decimal places of pi',
  META:JSON.stringify({schema:1,kind:'guide',title:'llvm-pi',language:'en',sources:['README.md','elm/src/Main.elm','chudnovsky.ll','bench/mpfr-pi.c','pi_reference.txt']}).replaceAll('<','\\u003c'),
  LEAD:html(opening), CONSOLE:escape(example), BENCH:section('Native benchmark'),
  LOCAL:section('Run locally'), METHOD:section('How it works'),
  PLOT:plot, CSS:read('web/style.css'), PLOTTER:inline('plot'),
  WASM:fs.readFileSync(wasm).toString('base64'), REFERENCE:reference,
  GHOSTTY:read(ghostty+'/dist/ghostty-web.umd.cjs'),
  LICENSE:escape(read(ghostty+'/LICENSE')), EDITORLICENSE:escape(read('LineEditor-LICENSE')),
  WORKER:inline('compute')+`
onmessage=({data})=>{
  const report = progress => postMessage({progress})
  postMessage(compute(data.module,data.n,data.n>=100000 ? report : undefined))
}`,
  ELM:read(frontend+'/elm.min.js'), RENDERER:read('ghostty.mjs').replace(/^export /gm,''),
  RUNTIME:read('web/runtime.js'), APP:read('web/app.js')
}
const used = new Set()
const page=read('web/page.html').replace(/@@([A-Z]+)@@/g,(_,key)=>{
  if(typeof parts[key]!=='string') throw Error('Unknown template field '+key)
  used.add(key)
  return parts[key]
})
if (used.size!==Object.keys(parts).length) throw Error('Unused field')
fs.writeFileSync(out+'/README.html',page)
const png = (name,w,h,body) => execFileSync('rsvg-convert',['-o',out+'/'+name+'.png'],{
  input:'<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'">'+body+'</svg>'
})
png('icon',180,180,'<circle cx="90" cy="90" r="89" fill="#bf4122"/><path d="M35 62Q39 48 55 48H150L144 68H124L115 111Q111 127 137 115L130 135Q82 151 94 109L103 68H78L65 135H42L57 68H31Z" fill="white"/>')
png('card',1200,630,'<rect width="1200" height="630" fill="#193549"/><g font-family="DejaVu Sans" fill="white"><text x="76" y="200" font-size="52">llvm-pi</text><text x="72" y="339" font-size="106" font-weight="bold">Compute π</text><text x="77" y="434" font-size="45" fill="#a0f6d3">'+reference.slice(0,18)+'…</text></g><g transform="translate(742 107) scale(1.30)">'+plot.replace('<svg ','<svg width="320" height="320" ').replaceAll('#193549','white')+'</g>')
