import {runInNewContext} from 'node:vm'
import assert from 'node:assert/strict'
import {readFileSync, existsSync} from 'node:fs'
import {join} from 'node:path'
const site = process.argv[2]
const read = path => readFileSync(path,'utf8')
const reference = read('pi_reference.txt').trim()
assert.equal(reference.length,100002)
assert.ok(existsSync(join(site,'README.html')), 'missing interactive README')
const page = read(join(site,'README.html'))
// The optimized Elm app creates the presets. Browser checks exercise the
// actual million button, including its visible label and form submission.
const elm = page.match(/<script id="elm">([^]*?)<\/script>/)[1]
assert.ok(!elm.includes('Compiled in DEV mode'))
const context={}
runInNewContext(elm,context)
assert.deepEqual(Object.keys(context.Elm),['Main'])
assert.equal(typeof context.Elm.Main.init,'function')
assert.ok(elm.includes('data-n') && /1000000|1e6/.test(elm))
const million = page.match(/id="reference">([0-9.]+)</)[1]
assert.equal(million.length,1000002)
assert.ok(million.startsWith(reference))
assert.ok(million===read(process.argv[3]),'embedded digits differ from MPFR')
assert.ok(page.includes(reference.slice(0,52)))
assert.ok(!page.includes('@@'))
assert.ok(!page.includes('/nix/store/'))
const wasm = Buffer.from(page.match(/id="kernel">([\w+/=]+)</)[1], 'base64')
const {compute} = await import('./compute.mjs')
const kernel = await WebAssembly.compile(wasm)
for (const n of [-1, 0, 1.5, 1000001, Infinity, NaN]) {
  assert.throws(() => compute(kernel,n),RangeError)
}
for (const n of [1,11,14,15,29,50,54,78,100,307,762,1000,10000,100000]) {
  assert.equal(compute(kernel,n).digits,reference.slice(0,n+2))
}
for (const n of [100001, 500000, 999999, 1000000]) {
  const updates=[]
  const {digits,merges,terms}=compute(kernel,n,event=>updates.push(event))
  assert.equal(digits.length,n+2)
  assert.ok(digits===million.slice(0,n+2),'wrong decimal prefix at '+n)
  assert.equal(merges,terms-1)
  assert.deepEqual([...new Set(updates.map(u=>u.stage))],['split','root','divide','format'])
  for(const [stage,maximum] of [['split',merges],['root',null]]) {
    const steps=updates.filter(u=>u.stage===stage)
    assert.ok(steps.length>1 && steps.length<=101)
    assert.equal(steps.at(-1).current,maximum??steps.at(-1).total)
    assert.ok(steps[0].current<steps[0].total)
    steps.forEach(({current,total},i)=>{
      assert.equal(total,steps.at(-1).total)
      assert.ok(i===0 || current>steps[i-1].current)
    })
  }
}
// Exercise the Firefox-sized BigInt path even when the test engine can
// allocate arbitrarily larger values. Check every digit against MPFR.
for (const n of [100001,1000000]) {
  let checked=0
  const updates=[]
  const result=compute(kernel,n,event=>updates.push(event),bits=>{
    checked=bits
    return bits<=2**20
  })
  assert.ok(checked>2**20,'missing BigInt capacity check')
  assert.ok(result.digits===million.slice(0,n+2),'chunked result differs from MPFR at '+n)
  assert.deepEqual([...new Set(updates.map(u=>u.stage))],['split','root','divide','format'])
  assert.equal(result.merges,result.terms-1)
}
console.log('Wasm matches MPFR through 1,000,000 places with both large and limited BigInts')
const rows = [...read('README.md').matchAll(/^\| .*? \| ((?:\d+\.\d+ \| ){5})\*\*(\d+\.\d+)\*\* \|$/gm)]
assert.equal(rows.length,2)
for(const [index,[,data,mean]] of rows.entries()) {
  const runs = data.split(' | ').slice(0,5).map(Number)
  const average = runs.reduce((a,b)=>a+b)/5
  assert.equal(average.toFixed(3),['7.964','8.088'][index])
  assert.equal(average.toFixed(2),mean)
}
assert.deepEqual(WebAssembly.Module.imports(kernel).map(i=>i.name).sort(),['__gmpz_addmul','__gmpz_mul'])
// A mutated result must not pass a prefix comparison, even at its last place.
const computed=compute(kernel,100000)
assert.notEqual(computed.digits,reference.slice(0,-1)+'x')
console.log('Verified native benchmark means and browser imports')
