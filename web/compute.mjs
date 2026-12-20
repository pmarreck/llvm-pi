// No reference digits enter this module. GMP's two merge operations are
// supplied by BigInt. The IR writes signed counts of 64-bit limbs at leaves.
// A size of zero marks a merged value held entirely on the JS side.
// @big_o {"function":"compute::compute","id":"merges","n":"decimal places","work":"addmul calls","model":"O(n)"}
export function compute(module, n) {
  if (!Number.isInteger(n) || n < 1 || n > 100000) throw new RangeError('Use 1 to 100000 places')
  const values = new Map()
  let merges = 0
  function read(ptr) {
    const size = view.getInt32(ptr + 4,true)
    if (!size) return values.get(ptr)
    const addr = view.getUint32(ptr + 8,true)
    let x = view.getBigUint64(addr,true)
    if (Math.abs(size) === 2) x += view.getBigUint64(addr + 8,true) << 64n
    return size < 0 ? -x : x
  }
  function save(ptr,x) {
    view.setInt32(ptr + 4,0,true)
    values.set(ptr,x)
  }
  const {exports} = new WebAssembly.Instance(module,{env:{
    __gmpz_mul(d,a,b) { save(d,read(a)*read(b)) },
    __gmpz_addmul(d,a,b) { merges++; save(d,read(d)+read(a)*read(b)) }
  }})
  const view = new DataView(exports.memory.buffer)
  const terms = Math.floor(n/14.181647462725478) + 1
  const q = read(exports.split(terms)), t = read(exports.sum())
  // Add k=0, then use integer Newton iteration on a scaled square root.
  const scale = 10n ** BigInt(n + 16)
  const radicand = 10005n * scale * scale
  let root = 101n * scale
  for (;;) {
    const next = (root + radicand / root) >> 1n
    if (next >= root) break
    root = next
  }
  const raw = String(426880n * root * q / (t + 13591409n*q))
  return {digits:raw[0] + '.' + raw.slice(1,n+1),terms,merges}
}
