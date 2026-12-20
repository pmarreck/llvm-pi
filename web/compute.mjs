// No reference digits enter this module. GMP's two merge operations are
// supplied by BigInt. The IR writes signed counts of 64-bit limbs at leaves.
// A size of zero marks a merged value held entirely on the JS side.
// @big_o {"function":"compute::compute","id":"merges","n":"decimal places","work":"addmul calls","model":"O(n)"}
export function compute(module, n, progress=()=>{}, fits=canAllocate) {
  if (!Number.isInteger(n) || n < 1 || n > 1000000) throw new RangeError('Use 1 to 1000000 places')
  const terms = Math.floor(n/14.181647462725478) + 1
  const total = terms-1
  const stride = Math.ceil(total/100)
  // A leaf denominator is at most 102 bits. Including the decimal
  // scale, the numerator needs under 11 bits per place plus guard bits.
  const {leaf,mul,add,finish}=n>100000 && !fits(11*n+1024)
    ? chunkMath()
    : {leaf:x=>x,mul:(a,b)=>a*b,add:(a,b)=>a+b,finish:single}
  const values = new Map()
  let merges = 0
  function read(ptr) {
    const size = view.getInt32(ptr + 4,true)
    if (!size) return values.get(ptr)
    const addr = view.getUint32(ptr + 8,true)
    let x = view.getBigUint64(addr,true)
    if (Math.abs(size) === 2) x += view.getBigUint64(addr + 8,true) << 64n
    return leaf(size < 0 ? -x : x)
  }
  function save(ptr,x) {
    view.setInt32(ptr + 4,0,true)
    values.set(ptr,x)
  }
  const {exports} = new WebAssembly.Instance(module,{env:{
    __gmpz_mul(d,a,b) { save(d,mul(read(a),read(b))) },
    __gmpz_addmul(d,a,b) {
      save(d,add(read(d),mul(read(a),read(b))))
      merges++
      if (merges===total || merges%stride===0) progress({stage:'split',current:merges,total})
    }
  }})
  const view = new DataView(exports.memory.buffer)
  const ptr = exports.split(terms)
  if (!ptr || merges!==total) throw Error('Incomplete binary split')
  const q = read(ptr), t = read(exports.sum())
  const raw = finish(q,t,n,progress)
  return {digits:raw[0] + '.' + raw.slice(1,n+1),terms,merges}
}

function single(q,t,n,progress) {
  const root = scaledRoot(n,progress)
  progress({stage:'divide'})
  const value = 426880n * root * q / (t + 13591409n*q)
  progress({stage:'format'})
  return String(value)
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

// Firefox caps one BigInt at 2^20 bits. In the fast path, even the
// final numerator can be much wider than the requested decimal digits.
// Probe capacity once per large job, before starting the series.
function canAllocate(bits) {
  try {
    return (1n << BigInt(bits-1)) > 0n
  } catch (error) {
    if(error instanceof RangeError) return false
    throw error
  }
}

// Little-endian base 10^width. Only the top limb can be negative.
// The power of ten lets us format each limb independently as well.
function chunkMath() {
  // Fit one million places and three guard limbs into a 512-limb tree.
  const width=1984
  const base=10n**BigInt(width)
  function normalize(v) {
    if(v.length===1 && -base<v[0] && v[0]<base) return v
    let carry=0n
    for(let i=0;i<v.length || carry;i++) {
      const x=(v[i]??0n)+carry
      carry=x/base
      v[i]=x-carry*base
      if(v[i]<0n && (i<v.length-1 || carry)) {
        v[i]+=base
        carry--
      }
    }
    while(v.length>1 && !v.at(-1)) v.pop()
    return v
  }
  function plus(a,b) {
    if(a.length<b.length) return plus(b,a)
    const v=a.slice()
    for(let i=0;i<b.length;i++) v[i]+=b[i]
    return v
  }
  // Karatsuba on coefficient arrays. Delay carries until the complete
  // product so the three recursive multiplications need no divisions.
  // @big_o {"function":"compute::product","id":"carried-product","n":"limbs","work":"limb products","model":"O(n^1.585)"}
  function product(a,b) {
    if(a.length<b.length) return product(b,a)
    if(!b.length) return []
    if(b.length===1) return a.map(x=>x*b[0])
    const k=Math.ceil(a.length/2)
    const l=a.slice(0,k), h=a.slice(k)
    const u=b.slice(0,k), v=b.slice(k)
    const lo=product(l,u), hi=product(h,v)
    const mid=product(plus(l,h),plus(u,v))
    for(let i=0;i<lo.length;i++) mid[i]-=lo[i]
    for(let i=0;i<hi.length;i++) mid[i]-=hi[i]
    const out=Array(a.length+b.length-1).fill(0n)
    for(let i=0;i<lo.length;i++) out[i]+=lo[i]
    // An uneven split can leave a canceled leading zero in mid.
    for(let i=0;i<mid.length && i+k<out.length;i++) out[i+k]+=mid[i]
    for(let i=0;i<hi.length;i++) out[i+2*k]+=hi[i]
    return out
  }
  const mul=(a,b)=>normalize(product(a,b))
  const add=(a,b)=>normalize(plus(a,b))
  const shift=(a,k)=>k<0 ? a.slice(-k) : Array(k).fill(0n).concat(a)
  // Start with two limbs. Each Newton step doubles precision, keeping
  // one limb in reserve to absorb rounding of the previous iteration.
  function refine(x,target,step) {
    const sizes=[]
    for(let k=target;k>2;k=Math.ceil((k+1)/2)) sizes.push(k)
    let p=2
    for(const k of sizes.reverse()) {
      x=step(x,p,k)
      p=k
    }
    return x
  }
  function finish(q,t,n,progress) {
    const target=Math.ceil(n/width)+3
    const seed=scaledRoot(2*width-16,()=>{})/10005n
    const bits=k=>Math.floor(k*width*Math.log2(10))
    const root=refine(normalize([seed]),target,(x,p,k)=>{
      // x(3 - 10005 x²)/2, scaled from base^p to base^k.
      const delta=add(shift([3n],2*p),mul([-10005n],mul(x,x)))
      const next=shift(mul(mul(x,delta),[base/2n]),k-3*p-1)
      progress({stage:'root',current:bits(k),total:bits(target)})
      return next
    })
    progress({stage:'divide'})
    const d=add(t,mul(q,[13591409n]))
    // D = d / base^d.length is in [1/base,1). Use x(2 - D x)
    // for 1/D, taking two extra limbs of D at each working precision.
    const top=shift(d,3-d.length).reduceRight((a,b)=>a*base+b)
    const inv=refine(normalize([base**5n/top]),target,(x,p,k)=>{
      const denom=shift(d,k+2-d.length)
      const dx=shift(mul(denom,x),-p-1)
      const correction=add(shift([2n],k+1),dx.map(v=>-v))
      return shift(mul(x,correction),-p-1)
    })
    const ratio=shift(mul(inv,shift(q,target+2-d.length)),-target-2)
    const value=shift(mul(mul(root,ratio),[426880n*10005n]),-target)
    progress({stage:'format'})
    return value.reverse().map((x,i)=>i?String(x).padStart(width,'0'):String(x)).join('')
  }
  return {leaf:x=>[x],mul,add,finish}
}
