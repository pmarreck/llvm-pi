// Exercise the actual generated document over Chromium's private debugging pipe.
import {spawn} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const [source,shots] = process.argv.slice(2)
const url = source.startsWith('https://') ? source : pathToFileURL(path.resolve(source,'README.html')).href
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'pi-test-'))
const expected = fs.readFileSync('pi_reference.txt','utf8')
const browser = spawn('chromium',[...(process.env.NIX_BUILD_TOP && !source.startsWith("https:") ? ["--no-sandbox"] : []),'--headless','--disable-gpu','--no-first-run','--disable-background-networking',
  '--remote-debugging-pipe','--user-data-dir='+profile,'about:blank'],
  {stdio:['ignore','ignore','inherit','pipe','pipe']})
let id=0,buf=''
const callbacks=new Map()
const events=new Map()
browser.stdio[4].setEncoding('utf8').on('data',data=>{
  buf+=data
  while(buf.includes('\0')){
    const j=buf.indexOf('\0'), msg=JSON.parse(buf.slice(0,j))
    if(msg.method==="Runtime.consoleAPICalled") console.log(msg.params.args.map(a=>a.description))
    buf=buf.slice(j+1)
    if(callbacks.has(msg.id)){callbacks.get(msg.id)(msg);callbacks.delete(msg.id)}
    if(events.has(msg.method)){events.get(msg.method)(msg);events.delete(msg.method)}
  }
})
function send(method,params={},sessionId) {
  return new Promise((resolve,reject)=>{
    const current=++id
    callbacks.set(current,m=>m.error?reject(Error(m.error.message)):resolve(m.result))
    browser.stdio[3].write(JSON.stringify({id:current,method,params,sessionId})+'\0')
  })
}
try {
  const {targetId}=await send('Target.createTarget',{url:'about:blank'})
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true})
  const dom=(m,a)=>send(m,a,sessionId)
  const js=async expression=>{
    const r=await dom('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
    if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text)
    return r.result.value
  }
  await dom('Page.enable')
  await dom("Runtime.enable")
  const navigate=async target=>{
    const ready=new Promise(resolve=>events.set('Page.loadEventFired',resolve))
    const result=await dom('Page.navigate',{url:target})
    assert.ok(!result.errorText,result.errorText)
    await ready
  }
  const finished=async n=>{
    const state=await js(`new Promise(resolve=>{
      const status=document.querySelector('#status')
      const check=()=>{if(/verified|unavailable|mismatch/.test(status.textContent))resolve(status.textContent)}
      new MutationObserver(check).observe(status,{childList:true});check()
    })`)
    assert.match(state,/verified/)
    assert.equal(await js('q("#digits").textContent===q("#reference").textContent.slice(0,'+(n+2)+')'),true)
    if(n<=100000) assert.equal(await js('q("#digits").textContent.slice(-50)'),expected.slice(0,n+2).slice(-50))
  }
  // Drive ghostty-web 0.4's 530 ms blink clock by hand. The unmodified
  // renderer still paints the prompt and cursor on real animation frames.
  const {identifier}=await dom('Page.addScriptToEvaluateOnNewDocument',{source:`
    const blinkTimers=new Map()
    const schedule=window.setInterval, clear=window.clearInterval
    let nextTimer=0
    window.setInterval=(fn,ms,...args)=>{
      if(ms!==530) return schedule(fn,ms,...args)
      blinkTimers.set(--nextTimer,fn)
      return nextTimer
    }
    window.clearInterval=id=>{if(!blinkTimers.delete(id)) clear(id)}
    async function cursorFrame(tick) {
      if(tick) for(const fn of blinkTimers.values()) fn()
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      const canvas=document.querySelector('#tty canvas')
      const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
      // Prompt and block share the gold ink. Only the solid block has
      // a filled 6 by 10 rectangle.
      const gold=i=>pixels[i]===255 && pixels[i+1]===198 && pixels[i+2]===0
      for(let y=0;y<=canvas.height-10;y++) {
        scan: for(let x=0;x<=canvas.width-6;x++) {
          for(let row=y;row<y+10;row++) for(let col=x;col<x+6;col++)
            if(!gold(4*(row*canvas.width+col))) continue scan
          return true
        }
      }
      return false
    }
  `})
  const frame=tick=>js('cursorFrame('+tick+')')
  const blinking=async()=>{
    assert.equal(await frame(false),true)
    assert.equal(await frame(true),false)
    assert.equal(await frame(true),true)
    assert.equal(await frame(true),false)
  }
  const steady=async()=>{
    assert.equal(await frame(false),true)
    assert.equal(await frame(true),true)
    assert.equal(await js('blinkTimers.size'),0)
  }
  for (const width of [1360,390,320]) {
    await dom('Emulation.setDeviceMetricsOverride',{width,height:width===1360?940:844,deviceScaleFactor:1,mobile:width<800})
    await dom('Emulation.setTouchEmulationEnabled',{enabled:width<800})
    await navigate(url+'?layout='+width)
    await finished(50)
    assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true)
    assert.equal(await js('!!q("#tty canvas")'),true)
    assert.equal(await js('!q("#console").hidden && !!tty'),true)
    assert.equal(await js('q("#tty").contains(document.activeElement)'),await js('matchMedia("(min-width: 801px) and (pointer: fine), (min-width: 801px) and (pointer: none)").matches'))
    assert.equal(await js('getComputedStyle(q("summary")).cursor'),'pointer')
    assert.equal(await js('document.querySelectorAll("head #frontmatter").length'),1)
    assert.equal(await js('JSON.parse(q("#frontmatter").textContent).schema'),1)
    await js('new Promise(requestAnimationFrame)')
    if(shots) fs.writeFileSync(path.join(shots,'page-'+width+'.png'),Buffer.from((await dom('Page.captureScreenshot')).data,'base64'))
    const transparent='rgba(0, 0, 0, 0)'
    assert.deepEqual(await js(`[q('#tty'),q('#tty textarea')].map(el=>getComputedStyle(el).caretColor)`),
      [transparent,transparent])
    assert.notEqual(await js('getComputedStyle(count).caretColor'),transparent)
    if(await js('q("#tty").matches(":focus-within")')) await blinking()
    else await steady()
    await js('count.focus()')
    await steady()
    await js('q("#tty").focus()')
    assert.notEqual(await js('getComputedStyle(q("#tty")).boxShadow'),'none')
    await blinking()
    await js('count.focus();tty.focus()')
    await blinking()
    // Keep the keyboard input selected while simulating another window
    // taking focus. Background tabs can suspend animation frames entirely.
    await js(`Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>false})
      window.dispatchEvent(new Event('blur'))`)
    await steady()
    await js("delete document.hasFocus;window.dispatchEvent(new Event('focus'))")
    await blinking()
    await js('count.focus()')
    await steady()
    await js('q("[data-n=\'100000\']").click()')
    await finished(100000)
    assert.equal(await js('q("#digits").textContent'),expected)
    assert.equal(await js('q("#range").textContent'),'Places 99,951 – 100,000')
    assert.equal(await js('count.max'),'1000000')
    assert.equal(await js('count.value="1000001"; count.validity.rangeOverflow'),true)
    const million = 'q("[data-n=\'1000000\']")'
    assert.equal(await js(million+'.textContent'),'1,000,000')
    assert.equal(await js(`(()=>{
      ${million}.click()
      const started=!q('#progress').hidden && !q('#stop').hidden
      q('#stop').click()
      return started && q('#progress').hidden && q('#result').hidden
    })()`),true)
    await js(`
      window.phases=[]
      new MutationObserver(()=>{
        const bar=q('#progress')
        if(!bar.hidden) phases.push([bar.dataset.stage,bar.position])
      }).observe(q('#progress'),{attributes:true})
      ${million}.click()
    `)
    await finished(1000000)
    assert.equal(await js('phases.some(([s,p])=>s==="split" && p>0 && p<1)'),true)
    assert.equal(await js('phases.some(([s,p])=>s==="root" && p>0 && p<1)'),true)
    assert.equal(await js('q("#progress").hidden && q("#stop").hidden'),true)
    assert.equal(await js('q("#digits").textContent.length'),1000002)
    assert.equal(await js('q("#digits").childElementCount'),200)
    assert.equal(await js(`(async()=>{
      const box=q('#digits')
      box.scrollTop=box.scrollHeight
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      box.scrollTop=box.scrollHeight
      return box.lastElementChild.textContent.endsWith(reference.slice(-50))
        && box.lastElementChild.getBoundingClientRect().top<box.getBoundingClientRect().bottom
    })()`),true)
    // Exercise the actual copy handler without touching the system clipboard.
    assert.equal(await js(`(async()=>{
      let copied
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:s=>{copied=s}}})
      await q('#copy').onclick({currentTarget:q('#copy')})
      delete navigator.clipboard
      return copied===reference
    })()`),true)
    assert.equal(await js('q("#range").textContent'),'Places 999,951 – 1,000,000')
    assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true)
    assert.match(await js('show({digits:q("#digits").textContent.slice(0,-1)+"x"});q("#status").textContent'),/mismatch/)
    await js(million+'.click();q("#reset").click()')
    await finished(50)
    assert.equal(await js('q("#progress").hidden'),true)
    assert.equal(await js('q("#digits").childElementCount'),0)
    await js('q("#tty textarea").focus()')
    const typeCount=async value=>{
      for (const key of [...value,'Enter']) {
        await dom('Input.dispatchKeyEvent',{type:'keyDown',key,text:key==='Enter'?'\r':key,code:key==='Enter'?'Enter':'Digit'+key})
        await dom('Input.dispatchKeyEvent',{type:'keyUp',key})
      }
    }
    await typeCount('10000001')
    assert.match(await js('q("#status").textContent'),/Enter a whole number/)
    await typeCount('78')
    await finished(78)
    assert.equal(await js('count.value="0";q("form").requestSubmit();count.validity.rangeUnderflow'),true)
    assert.match(await js('run("100000");q("#stop").click();q("#status").textContent'),/canceled/)
    await js('count.value="360";q("form").requestSubmit()')
    await finished(360)
    assert.equal(await js('q("#digits").textContent'),expected.slice(0,362))
    await js('run("100000");q("#reset").click()')
    await finished(50)
    assert.match(await js('show({digits:"3.14"});q("#status").textContent'),/mismatch/)
    console.log(width,'px · calculator, terminal, bounds, cancel, reset, mismatch passed')
  }
  await dom('Emulation.setDeviceMetricsOverride',{width:1360,height:860,deviceScaleFactor:1,mobile:false})
  await dom('Emulation.setTouchEmulationEnabled',{enabled:false})
  await navigate(url+'?fragment#native-benchmark')
  await finished(50)
  assert.equal(await js('q("#tty").matches(":focus-within")'),false)
  await steady()
  // A worker failure must release the busy state and leave the page usable.
  await js(`window.nativeWorker=Worker
    window.Worker=class extends nativeWorker {
      postMessage(){this.dispatchEvent(new ErrorEvent('error'))}
    }
    run("1000000")
    window.Worker=nativeWorker`)
  assert.match(await js('q("#status").textContent'),/failed.*1,000,000/)
  assert.equal(await js('q("#progress").hidden && !q("#controls").hidden && !q("#reset").hidden'),true)
  await js('q("#reset").click()')
  await finished(50)
  // Ghostty focuses its keyboard textarea on mouse down. A textarea
  // positioned at the document origin scrolls the canvas away mid-drag.
  const [left,y,right,initialScroll]=await js(`(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,
      value:{writeText:async text=>{window.copied=text}}})
    count.focus({preventScroll:true})
    const canvas=q('#tty canvas')
    canvas.scrollIntoView({block:'start',behavior:'instant'})
    const rect=canvas.getBoundingClientRect()
    const cell=Math.ceil(canvas.getContext('2d').measureText('M').width)
    return [rect.left+3,rect.top+7,rect.left+5.5*cell,scrollY]
  })()`)
  assert.ok(initialScroll>0 && y>=0 && y<860)
  const scrolls=[]
  for(const [type,x] of [['mousePressed',left],['mouseMoved',right],['mouseReleased',right]]) {
    await dom('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1})
    scrolls.push(await js('scrollY'))
  }
  const copied=await js('window.copied')
  assert.deepEqual({scrolls,copied},{scrolls:Array(3).fill(initialScroll),copied:'$ ./pi'})
  console.log('Terminal drag kept the page at',initialScroll,'and copied',copied)
  await dom('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  await dom('Emulation.setDeviceMetricsOverride',{width:320,height:844,deviceScaleFactor:1,mobile:true})
  await dom('Emulation.setTouchEmulationEnabled',{enabled:true})
  await dom('Page.addScriptToEvaluateOnNewDocument',{source:'window.WebAssembly=undefined'})
  await navigate(url+'?fallback')
  assert.equal(await js('!q("#example").hidden && q("#controls").hidden && q("#example").textContent.includes("3.14159265358")'),true)
  await dom('Emulation.setScriptExecutionDisabled',{value:true})
  await navigate(url+'?static#native-benchmark')
  assert.equal(await js('document.querySelectorAll("tbody tr").length'),2)
  assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true)
  assert.equal(await js('document.querySelector("#example").textContent.split("\\n")[1]'),expected.slice(0,52))
  console.log('No Wasm and no JavaScript fallbacks passed')
} finally {
  await send('Browser.close')
}
