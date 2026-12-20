const q = selector => document.querySelector(selector)
const reference = q('#reference').textContent
const count = q('#count')
const bar = q('#progress')
const output = q('#digits')
// Measure one block at the current width so offscreen blocks reserve their
// scroll space without laying out a million glyphs on the main thread.
const measure = new ResizeObserver(([entry])=>{
  if(entry.contentRect.height) output.style.setProperty('--block-height',entry.contentRect.height+'px')
})
const label = n => n.toLocaleString('en-US')
let tty,job,kernel,request
function status(message,error=false) {
  q('#status').textContent=message
  q('#status').dataset.error=error
}
function busy(running) {
  q('#run').hidden=running
  q('#stop').hidden=!running
  bar.hidden=q('#activity').hidden=!running || request<100000
  if(running) progress({stage:'split'})
}
const stages = {
  split:'1/4 · Series', root:'2/4 · Square root',
  divide:'3/4 · Dividing', format:'4/4 · Formatting digits'
}
function progress({stage,current,total}) {
  if(bar.hidden) return
  if(bar.dataset.stage!==stage) {
    bar.dataset.stage=stage
    q('#stage').textContent=stages[stage]
  }
  if(total) {
    bar.max=total
    bar.value=current
    const unit=stage==='split'?'merges':'bits'
    q('#detail').textContent=label(current)+' / '+label(total)+' '+unit
  } else {
    bar.removeAttribute('value')
    q('#detail').textContent=''
  }
}
function fallback() {
  busy(false)
  for (const id of ['#controls','#reset','#result']) q(id).hidden=true
  q('#example').hidden=false
  status('Live calculation unavailable. Showing the native CLI example.',true)
}
function failed() {
  // A worker belongs to just one request. A failure here doesn't mean
  // the browser can't run WebAssembly or accept a smaller calculation.
  busy(false)
  status('Calculation failed for '+label(request)+' places. Try a smaller count.',true)
  tty?.render('Calculation failed')
}
function cancel() {
  job.cancel()
  busy(false)
  status('Calculation canceled.')
  tty?.render('Canceled')
}
function run(value) {
  if(!/^\d{1,7}$/.test(value) || +value<1 || +value>Number(count.max)) {
    status('Enter a whole number from 1 to 1,000,000.',true)
    tty?.render('Use 1 to 1000000')
    return
  }
  request=Number(value)
  count.value=request
  busy(true)
  q('#result').hidden=true
  q('#copy').textContent='Copy digits'
  measure.disconnect()
  output.replaceChildren()
  document.querySelectorAll('[data-n]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.n===request))
  status('Computing '+label(request)+' places…')
  tty?.render('Computing…')
  job.start({module:kernel,n:request})
}
// @big_o {"function":"app::renderDigits","id":"digit-blocks","n":"places","work":"text blocks","model":"O(n)"}
function renderDigits(digits) {
  if(digits.length<=100002) {
    output.textContent=digits
    return
  }
  // Keep the leading "3." with the first 5,000 places. Adjacent inline
  // blocks preserve an uninterrupted string when selecting or copying.
  const fragment=document.createDocumentFragment()
  for(let i=2;i<digits.length;i+=5000) {
    const block=document.createElement('span')
    block.textContent=digits.slice(i===2 ? 0 : i,i+5000)
    fragment.append(block)
  }
  output.append(fragment)
  measure.observe(output.firstElementChild)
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
  renderDigits(digits)
  q('#work').textContent=label(terms)+' terms after k = 0 · '+label(merges)+' merges · WebAssembly + BigInt'
  q('#result').hidden=false
  output.scrollTop=0
  const sample=digits.slice(Math.max(2,digits.length-50))
  q('#drawing').innerHTML=draw(sample)
  q('#route').textContent=sample.slice(0,4).split('').join(' → ')
  q('#range').textContent='Places '+label(n-sample.length+1)+' – '+places
  status('✓ '+places+' / '+places+' decimals verified')
}
async function init() {
  const bytes=Uint8Array.from(atob(q('#kernel').textContent),c=>c.charCodeAt(0))
  kernel=await WebAssembly.compile(bytes)
  job=task(q('#worker').textContent,show,failed,progress)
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
