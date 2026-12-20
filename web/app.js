const q = selector => document.querySelector(selector)
const reference = q('#reference').textContent
const count = q('#count')
const label = n => n.toLocaleString('en-US')
let tty,job,kernel,request
function status(message,error=false) {
  q('#status').textContent=message
  q('#status').dataset.error=error
}
function busy(running) {
  q('#run').hidden=running
  q('#stop').hidden=!running
}
function fallback() {
  busy(false)
  for (const id of ['#controls','#reset','#result']) q(id).hidden=true
  q('#example').hidden=false
  status('Live calculation unavailable. Showing the native CLI example.',true)
}
function cancel() {
  job.cancel()
  busy(false)
  status('Calculation canceled.')
  tty?.render('Canceled')
}
function run(value) {
  if(!/^\d{1,6}$/.test(value) || +value<1 || +value>100000) {
    status('Enter a whole number from 1 to 100,000.',true)
    tty?.render('Use 1 to 100000')
    return
  }
  request=Number(value)
  count.value=request
  busy(true)
  q('#result').hidden=true
  q('#copy').textContent='Copy digits'
  q('#digits').textContent=''
  document.querySelectorAll('[data-n]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.n===request))
  status('Computing '+label(request)+' places…')
  tty?.render('Computing…')
  job.start({module:kernel,n:request})
}
// @big_o {"function":"app::show","id":"verify","n":"places","work":"decimal comparisons","model":"O(n)"}
function show({digits,terms,merges}) {
  busy(false)
  const n=request, places=label(n)
  if(digits!==reference.slice(0,n+2)) {
    status('Reference mismatch. The calculation failed verification.',true)
    tty?.render('Reference mismatch')
    return
  }
  q('#example').hidden=true
  tty?.render('$ ./pi '+n+'\r\n\x1b[32m'+digits.slice(0,52)+(n>50?'…':'')+'\x1b[0m')
  q('#result-title').textContent=places+(n===1?' decimal place':' decimal places')
  q('#digits').textContent=digits
  q('#work').textContent=label(terms)+' terms after k = 0 · '+label(merges)+' merges · WebAssembly + BigInt'
  q('#result').hidden=false
  const sample=digits.slice(Math.max(2,digits.length-50))
  q('#drawing').innerHTML=draw(sample)
  q('#route').textContent=sample.slice(0,4).split('').join(' → ')
  q('#range').textContent='Places '+label(n-sample.length+1)+' – '+places
  status('✓ '+places+' / '+places+' decimals verified')
}
async function init() {
  const bytes=Uint8Array.from(atob(q('#kernel').textContent),c=>c.charCodeAt(0))
  kernel=await WebAssembly.compile(bytes)
  job=task(q('#worker').textContent,show,fallback)
  q("#controls").hidden=false
  try {
    tty=await terminal(q('#tty'),'places > ',run)
  } catch (error) {
    console.error(error)
    q('#console').hidden=true
  }
  q('#controls').hidden=q('#reset').hidden=false
  q('form').onsubmit=e=>{e.preventDefault();run(count.value)}
  q('#stop').onclick=cancel
  q('#reset').onclick=()=>run('50')
  document.querySelectorAll('[data-n]').forEach(b=>b.onclick=()=>run(b.dataset.n))
  q('#copy').onclick=async e=>{
    const button=e.currentTarget
    try {
      await navigator.clipboard.writeText(q('#digits').textContent)
      button.textContent='Copied'
    } catch {
      const range=document.createRange()
      range.selectNodeContents(q('#digits'))
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      button.textContent='Selected'
    }
  }
  run('50')
  if(tty && !location.hash && document.activeElement===document.body &&
    matchMedia('(min-width: 801px) and (pointer: fine), (min-width: 801px) and (pointer: none)').matches) {
    tty.focus()
  }
}
init().catch(fallback)
