import assert from 'node:assert/strict'
import fs from 'node:fs'
import {compute} from '../web/compute.mjs'
const kernel=await WebAssembly.compile(fs.readFileSync(process.argv[2]))
const ref=fs.readFileSync('pi_reference.txt','utf8')
// A binary tree with t leaves must perform exactly t-1 T merges.
const counts=[1024,2048,4096,8192,16384].map(n=>{
  const result=compute(kernel,n)
  assert.equal(result.digits,ref.slice(0,n+2))
  return result.merges
})
function check(series){
  for(let i=1;i<series.length;i++){
    const ratio=series[i]/series[i-1]
    assert.ok(1.98<=ratio && ratio<=2.02,'merge growth')
  }
  assert.deepEqual(series,[72,144,288,577,1155])
}
check(counts)
assert.throws(()=>check(counts.map(c=>c*c)),/merge growth/)
assert.throws(()=>check(counts.map(c=>2*c)),assert.AssertionError)
console.log('Binary split merge counts:',counts.join(', '))
