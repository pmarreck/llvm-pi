// A new worker owns each computation. Ignore replies from terminated jobs.
function workerTask(source) {
  let active
  const cancel=()=>{active?.terminate();active=null}
  function start(input,receive,fail) {
    cancel()
    let url
    try {
      url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
      const worker=active=new Worker(url)
      worker.onmessage=({data})=>{
        if(active!==worker) return
        if(!data?.progress) cancel()
        receive(data)
      }
      worker.onerror=worker.onmessageerror=event=>{
        event.preventDefault()
        if(active!==worker) return
        cancel()
        fail()
      }
      worker.postMessage(input)
    } catch {
      cancel()
      fail()
    } finally {
      if(url) URL.revokeObjectURL(url)
    }
  }
  return {start,cancel}
}

// The adapter only lays out the transcript and positions the native block.
// Elm supplies the entire editable ASCII line and insertion index.
function registerTerminal(send) {
  customElements.define('pi-terminal',class extends HTMLElement {
    connectedCallback() {
      try {
        const term=this.term=new GhosttyWeb.Terminal({
          cols:30,rows:8,fontSize:15,scrollback:0,cursorBlink:false,
          fontFamily:'"Berkeley Mono",monospace',
          theme:{background:'#193549',foreground:'#fff',cursor:'#ffc600',yellow:'#ffc600',green:'#a0f6d3'}
        })
        const focus=term.focus
        term.focus=()=>{}
        try { term.open(this) } finally { term.focus=focus }
        const keyboard=this.querySelector('textarea')
        keyboard.setAttribute('aria-label','Decimal places, then Enter')
        this.release=attachCursor(term,this)
        this.paste=event=>{
          event.preventDefault()
          event.stopImmediatePropagation()
          send({kind:'paste',text:event.clipboardData.getData('text/plain').slice(0,128)})
        }
        this.addEventListener('paste',this.paste,true)
        this.keys=term.onData(text=>send({kind:'keys',text:text.slice(0,128)}))
        const fit=()=>{
          const cols=Math.min(400,Math.max(16,Math.floor(this.clientWidth/term.renderer.getMetrics().width)))
          if(cols!==term.cols) term.resize(cols,8)
          send({kind:'columns',columns:cols})
          this.paint()
        }
        fit()
        this.size=new ResizeObserver(fit)
        this.size.observe(this)
        if(!location.hash && document.activeElement===document.body &&
          matchMedia('(min-width:801px) and (pointer:fine), (min-width:801px) and (pointer:none)').matches)
          keyboard.focus({preventScroll:true})
      } catch {
        send({kind:'terminalError'})
      }
    }
    set screen(frame) {
      const {output,line,row,column}=frame
      if(typeof output!=='string' || typeof line!=='string' || !Number.isInteger(row) || !Number.isInteger(column)
        || row<0 || row>3 || column<0 || column>=400 || line.length>32) throw Error('Invalid terminal frame')
      const old=this.frame
      this.frame=frame
      if(this.term && (old?.line!==line || old.column!==column || old.row!==row || old.output!==output)) this.paint()
    }
    paint() {
      const {output,line,row,column}=this.frame
      const prompt='places > '
      const cols=this.term.cols
      const rows=output.replace(/\x1b\[[0-9;]*m/g,'').split('\r\n')
        .reduce((count,row)=>count+Math.max(1,Math.ceil(row.length/cols)),0)
      const position='\x1b['+(rows+1+row)+';'+(column+1)+'H'
      this.term.write('\x1b[2J\x1b[H'+output+'\r\n\x1b[33m'+prompt+'\x1b[0m'+line+position)
    }
    disconnectedCallback() {
      this.removeEventListener('paste',this.paste,true)
      this.size?.disconnect()
      this.keys?.dispose()
      this.release?.()
      this.term?.dispose()
      this.term=null
    }
  })
}
