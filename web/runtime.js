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

// Elm supplies plain output lines and a zero-based insertion point.
// The shared renderer validates each frame and reflows it on resize.
function registerTerminal(send) {
  customElements.define('pi-terminal',class extends HTMLElement {
    connectedCallback() {
      const input=kind=>text=>send({kind,text:text.slice(0,128)})
      try {
        this.term=new GhosttyWeb.Terminal({
          cols:30,rows:8,fontSize:15,scrollback:0,fontFamily:ghosttyFont,
          theme:{background:'#193549',foreground:'#a0f6d3',cursor:'#ffc600',cursorAccent:'#193549',yellow:'#ffc600'}
        })
        this.session=openGhostty(this.term,this,{
          rows:8,minCols:16,maxCols:400,autoFocus:true,
          label:'Decimal places, then Enter',
          onData:input('keys'),onPaste:input('paste')
        })
        this.session.paint(this.frame)
      } catch {
        send({kind:'terminalError'})
      }
    }
    set screen(frame) {
      const old=this.frame
      this.frame=frame
      if(old && old.text===frame.text && old.cursor===frame.cursor && old.prefix===frame.prefix &&
        old.output.length===frame.output.length && old.output.every((line,i)=>line===frame.output[i])) return
      this.session?.paint(frame)
    }
    disconnectedCallback() {
      if(this.session) this.session.dispose()
      else this.term?.dispose()
      this.session=this.term=null
    }
  })
}
