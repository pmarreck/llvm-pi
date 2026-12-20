// Only browser capabilities cross this boundary. The Elm model owns the
// request ID, current result, controls, diagnostics and terminal input.
function connect(app) {
  const send=event=>app.ports.response.send(event)
  const reply=(id,type,body={})=>send({...body,kind:'reply',id,type})
  let kernel
  const task=workerTask(document.getElementById('worker').textContent)
  const act=message=>{
    const {action,id,n,digits}=message
    if(action==='cancel') return task.cancel()
    if(!Number.isSafeInteger(id) || id<1) throw Error('Invalid Elm request ID')
    if(action==='copy' && typeof digits==='string' && digits.length<=1000002) {
      copy(digits).then(result=>reply(id,result))
    } else if(action==='compute' && Number.isInteger(n) && n>0 && n<=1000000 && kernel) {
      task.start({module:kernel,n},data=>reply(id,data?.progress?'progress':'result',data),
        ()=>reply(id,'error'))
    } else {
      reply(id,'error')
    }
  }
  app.ports.request.subscribe(act)
  window.addEventListener('pagehide',event=>{
    if(!event.persisted) {
      task.cancel()
      app.ports.request.unsubscribe(act)
      document.getElementById('tty')?.remove()
    }
  })
  async function prepare() {
    try {
      const bytes=Uint8Array.from(atob(document.getElementById('kernel').textContent),c=>c.charCodeAt(0))
      kernel=await WebAssembly.compile(bytes)
    } catch {
      send({kind:'unsupported'})
      return
    }
    try {
      await GhosttyWeb.init()
      registerTerminal(send)
    } catch {
      send({kind:'terminalError'})
    }
    send({kind:'ready'})
  }
  prepare()
}

async function copy(digits) {
  try {
    await navigator.clipboard.writeText(digits)
    return 'copied'
  } catch {
    const output=document.getElementById('digits')
    if(!output || output.textContent!==digits) return 'copyError'
    try {
      const range=document.createRange()
      range.selectNodeContents(output)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      return 'selected'
    } catch {
      return 'copyError'
    }
  }
}

customElements.define('pi-path',class extends HTMLElement {
  set sample(digits) {
    if(/^[0-9]{1,50}$/.test(digits)) this.innerHTML=draw(digits)
  }
})

// Reserve only as much space as a rendered block of 5,000 digits needs.
// The browser can skip laying out the other blocks until they are visible.
customElements.define('pi-output',class extends HTMLElement {
  connectedCallback() {
    const first=this.querySelector('#digits span')
    if(!first) return
    this.measure=new ResizeObserver(([entry])=>{
      if(entry.contentRect.height) this.style.setProperty('--block-height',entry.contentRect.height+'px')
    })
    this.measure.observe(first)
  }
  disconnectedCallback() { this.measure?.disconnect() }
})

connect(Elm.Main.init({
  node:document.getElementById('mount'),
  flags:{reference:document.getElementById('reference').textContent,
    example:document.getElementById('example').textContent}
}))
