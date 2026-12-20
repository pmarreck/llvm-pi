// One worker per request. Termination also releases its memory on reset.
function task(source, done, fail, progress) {
  let active
  const cancel = () => { active?.terminate(); active = null }
  function start(input) {
    cancel()
    const url = URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
    try {
      const worker = active = new Worker(url)
      worker.onmessage = event => {
        if (active !== worker) return
        if (event.data.progress) {
          progress(event.data.progress)
          return
        }
        cancel()
        done(event.data)
      }
      worker.onerror = () => {
        if (active !== worker) return
        cancel()
        fail()
      }
      worker.postMessage(input)
    } catch {
      cancel()
      fail()
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  return {start,cancel}
}

// A bounded, single-line argument prompt. No shell or filesystem.
async function terminal(host,prompt,submit) {
  await GhosttyWeb.init()
  const term = new GhosttyWeb.Terminal({
    cols:30,rows:6,fontSize:15,scrollback:0,
    fontFamily:'"Berkeley Mono",monospace',
    theme:{background:'#193549',foreground:'#fff',cursor:'#ffc600',yellow:'#ffc600',green:'#a0f6d3'}
  })
  host.parentElement.hidden=false
  // open() calls focus(), which also queues a second focus. Let the page
  // choose when to focus, including after taps on touch screens.
  const focus=term.focus
  term.focus=()=>{}
  try { term.open(host) } finally { term.focus=focus }
  host.querySelector("textarea").setAttribute("aria-label","Decimal places, then Enter")
  // Ghostty accepts keys on either the editable host or its textarea.
  // A background window can keep its active element after losing focus.
  const syncCursor=()=>{
    term.options.cursorBlink=document.hasFocus() && host.contains(document.activeElement)
  }
  host.addEventListener('focusin',syncCursor)
  host.addEventListener('focusout',syncCursor)
  window.addEventListener('focus',syncCursor)
  window.addEventListener('blur',syncCursor)
  syncCursor()
  let line='',last=''
  function render(message) {
    last=message
    line=''
    term.write('\x1b[2J\x1b[H'+message+'\r\n\x1b[33m'+prompt+'\x1b[0m')
  }
  const fit = () => {
    const cols = Math.max(16,Math.floor(host.clientWidth/10))
    if(term.cols!==cols) {
      term.resize(cols,6)
      const pending=line
      render(last)
      line=pending
      if (line) term.write(line)
    }
  }
  fit()
  new ResizeObserver(fit).observe(host)
  term.onData(data => {
    if (data.includes('\x1b')) return
    for(const c of data.slice(0,80)) {
      if (c==='\r'||c==='\n') { submit(line); return }
      if(c==='\x7f'||c==='\b') {
        if (line) { line=line.slice(0,-1); term.write('\b \b') }
      } else if (c>=' ' && c<='~' && line.length<8) {
        line+=c
        term.write(c)
      }
    }
  })
  return {render,focus:()=>host.querySelector("textarea").focus({preventScroll:true})}
}
