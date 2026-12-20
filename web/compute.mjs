// No reference digits enter this module. GMP's two merge operations are
// supplied by BigInt. The IR writes signed counts of 64-bit limbs at leaves.
// A size of zero marks a merged value held entirely on the JS side.
// @big_o {"function":"compute::compute","id":"merges","n":"decimal places","work":"addmul calls","model":"O(n)"}
export function compute(module, n, progress=()=>{}) {
  if (!Number.isInteger(n) || n < 1 || n > 1000000) throw new RangeError('Use 1 to 1000000 places')
  const terms = Math.floor(n/14.181647462725478) + 1
  const total = terms-1
  const stride = Math.ceil(total/100)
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
    __gmpz_addmul(d,a,b) {
      save(d,read(d)+read(a)*read(b))
      merges++
      if (merges===total || merges%stride===0) progress({stage:'split',current:merges,total})
    }
  }})
  const view = new DataView(exports.memory.buffer)
  const ptr = exports.split(terms)
  if (!ptr || merges!==total) throw Error('Incomplete binary split')
  const q = read(ptr), t = read(exports.sum())
  const root = scaledRoot(n,progress)
  progress({stage:'divide'})
  const value = 426880n * root * q / (t + 13591409n*q)
  progress({stage:'format'})
  const raw = String(value)
  return {digits:raw[0] + '.' + raw.slice(1,n+1),terms,merges}
}

// Compute 1/sqrt(10005) in binary fixed point. Newton's x(3 - 10005 x²)/2
// doubles the correct bits each step. Use multiplication and shifts instead
// of dividing at the full target precision on every step.
// @big_o {"function":"compute::scaledRoot","id":"root-steps","n":"decimal places","work":"Newton steps","model":"O(log n)"}
function scaledRoot(n, progress) {
  const target = Math.ceil((n+16)*Math.log2(10))+32
  const widths = []
  let bits = target
  // Leave 12 bits of overlap for truncation and the seven leading zeros
  // of the reciprocal. Plan backwards so the final step hits target exactly.
  while (bits>24) {
    widths.push(bits)
    bits = Math.ceil((bits+12)/2)
  }
  // sqrt(10005) is close to 100.025. Seed at most 24 bits.
  let x = (1000n << BigInt(bits))/100025n
  for (let i=widths.length-1;i>=0;i--) {
    const next = widths[i]
    x = (x * ((3n << BigInt(2*bits)) - 10005n*x*x)) >> BigInt(3*bits+1-next)
    bits = next
    progress({stage:'root',current:bits,total:target})
  }
  const scale = 10n ** BigInt(n + 16)
  return (10005n*x*scale) >> BigInt(bits)
}
