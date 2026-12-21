// Exercise the actual generated document over Chromium's private debugging pipe.
import {spawn} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const [source,rendererCheck,shots] = process.argv.slice(2)
const {verifyRenderer} = await import(pathToFileURL(rendererCheck))
const url = source.startsWith('https://') ? source : pathToFileURL(path.resolve(source,'README.html')).href
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'pi-test-'))
const expected = fs.readFileSync('pi_reference.txt','utf8')
const browser = spawn('chromium',[...(process.env.NIX_BUILD_TOP && !source.startsWith("https:") ? ["--no-sandbox"] : []),'--headless','--disable-gpu','--no-first-run','--disable-background-networking',
  '--remote-debugging-pipe','--user-data-dir='+profile,'about:blank'],
  {stdio:['ignore','ignore','inherit','pipe','pipe']})
const errors=[]
let id=0,buf=''
const callbacks=new Map()
const events=new Map()
browser.stdio[4].setEncoding('utf8').on('data',data=>{
  buf+=data
  while(buf.includes('\0')){
    const j=buf.indexOf('\0'), msg=JSON.parse(buf.slice(0,j))
    if(msg.method==="Runtime.exceptionThrown" || (msg.method==="Runtime.consoleAPICalled" && msg.params.type==="error")) errors.push(JSON.stringify(msg.params).slice(0,500))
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

  const {identifier}=await dom('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.q=s=>document.querySelector(s)
    window.now=0
    performance.now=()=>window.now
    window.framesDone=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))
    window.edit=value=>{
      q('#count').value=value
      q('#count').dispatchEvent(new Event('input',{bubbles:true}))
    }
    window.submit=value=>{edit(value);q('form').requestSubmit()}
    window.nativeWorker=Worker
    window.waitFor=check=>new Promise((resolve,reject)=>{
      const deadline=setTimeout(()=>reject(Error('Waiting for '+check+': '+q('#status')?.textContent)),90000)
      function poll(){
        if(check()) { clearTimeout(deadline);resolve(true) }
        else requestAnimationFrame(poll)
      }
      poll()
    })
    window.mockReply=handler=>{
      window.Worker=class extends nativeWorker {
        postMessage(input){ handler(this,input) }
      }
    }
  `})
  const wait=condition=>js(`waitFor(()=>${condition})`)
  const frames=()=>js('framesDone()')
  const finished=async n=>{
    const label=n.toLocaleString('en-US')
    await wait(`q("#status")?.textContent.endsWith("/ ${label} decimals verified")`)
    await frames()
    assert.equal(await js(`q("#digits").textContent===q("#reference").textContent.slice(0,${n+2})`),true)
    if(n<=100000) assert.equal(await js('q("#digits").textContent'),expected.slice(0,n+2))
    assert.equal(await js('q("#progress") || q("#stop")'),null)
  }
  const key=async key=>{
    const code=/^\d$/.test(key)?'Digit'+key:key
    const text=key==='Enter'?'\r':key.length===1?key:''
    await dom('Input.dispatchKeyEvent',{type:'keyDown',key,text,code})
    await dom('Input.dispatchKeyEvent',{type:'keyUp',key,code})
  }
  const type=async s=>{for(const c of s) await key(c)}
  const viewport=(width,height)=>dom('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<800})
  const noOverflow=async()=>assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true)
  const million=`q('[data-n="1000000"]')`
  const calc=async n=>{
    await js(`submit('${n}')`)
    await finished(n)
  }
  const mismatch=async n=>{
    await js(`mockReply((worker,{n})=>{
      const terms=Math.floor(n/14.181647462725478)+1
      worker.dispatchEvent(new MessageEvent('message',{data:{
        digits:q('#reference').textContent.slice(0,n+1)+'x',terms,merges:terms-1
      }}))
    });submit('${n}')`)
    await wait('q("#status").textContent.includes("mismatch")')
    await js('window.Worker=nativeWorker')
    assert.equal(await js('!!q("#result")'),false)
  }
  for(const width of [1360,390,320,3440]) {
    await viewport(width,width===3440?1440:width===1360?940:844)
    await dom('Emulation.setTouchEmulationEnabled',{enabled:width<800})
    await navigate(url+'?layout='+width)
    await finished(50)
    await noOverflow()
    assert.equal(await js(`(()=>{
      const credit=q('footer a[href="https://usgraphics.com/products/berkeley-mono"]')
      return credit?.textContent==='Berkeley Mono' && credit.getBoundingClientRect().width>0
    })()`),true)
    assert.equal(await js('!!q("#tty canvas") && !!q("#console")'),true)
    assert.equal(await js('q("#tty").contains(document.activeElement)'),width>=800)
    assert.equal(await js('scrollY'),0)
    assert.equal(await js('document.querySelectorAll("head #frontmatter").length'),1)
    assert.equal(await js('JSON.parse(q("#frontmatter").textContent).schema'),1)
    if(width===3440) {
      assert.ok(await js('q("#workspace").clientWidth>2100 && q("#result").getBoundingClientRect().left>=q("#demo").getBoundingClientRect().right'))
    }
    if(shots) fs.writeFileSync(path.join(shots,'page-'+width+'.png'),Buffer.from((await dom('Page.captureScreenshot')).data,'base64'))
    const transparent='rgba(0, 0, 0, 0)'
    assert.deepEqual(await js(`[q('#tty'),q('#tty textarea')].map(el=>getComputedStyle(el).caretColor)`),[transparent,transparent])
    assert.notEqual(await js('getComputedStyle(q("#count")).caretColor'),transparent)
    await verifyCursor({dom,js,frames,key,type,finished,width,viewport})
    await js('q("summary").focus()')
    assert.equal(await js('getComputedStyle(q("summary")).cursor'),'pointer')
    assert.equal(await js('getComputedStyle(q("summary"),"::marker").cursor'),'pointer')
    await key('Enter')
    assert.equal(await js('q("details").open'),true)
    await noOverflow()
    await key('Enter')
    assert.equal(await js('q("details").open'),false)
    await js('window.scrollTo(0,0)')
    if(width<800) {
      const point=await js(`(()=>{const b=q('[data-n="1000"]').getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()`)
      await dom('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
      await dom('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
      await finished(1000)
    }
    await js(`q('[data-n="100000"]').click()`)
    await finished(100000)
    assert.equal(await js('q("#range").textContent'),'Places 99,951 – 100,000')
    assert.equal(await js('q("#count").max'),'1000000')
    assert.equal(await js('edit("1000001");q("#count").validity.rangeOverflow'),true)
    assert.equal(await js(million+'.textContent'),'1,000,000')
    await js(million+'.click()')
    await wait('!!q("#progress") && !!q("#stop")')
    await js('q("#stop").click()')
    await wait('q("#status").textContent.includes("canceled")')
    assert.equal(await js('!!q("#progress") || !!q("#result")'),false)
    await js(`
      window.phases=[]
      window.watch=new MutationObserver(()=>{
        const bar=q('#progress')
        if(bar) phases.push([bar.dataset.stage,bar.position])
      })
      watch.observe(q('#controls'),{attributes:true,childList:true,subtree:true})
      ${million}.click()
    `)
    await finished(1000000)
    await js('watch.disconnect()')
    for (const phase of ['split','root']) {
      assert.equal(await js(`phases.some(([s,p])=>s==="${phase}" && p>0 && p<1)`),true)
    }
    assert.equal(await js('q("#digits").childElementCount'),200)
    assert.equal(await js(`(async()=>{
      const box=q('#digits')
      box.scrollTop=box.scrollHeight
      await framesDone()
      box.scrollTop=box.scrollHeight
      return box.lastElementChild.textContent.endsWith(q('#reference').textContent.slice(-50))
        && box.lastElementChild.getBoundingClientRect().top<box.getBoundingClientRect().bottom
    })()`),true)
    await js(`Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async s=>{window.copied=s}}})
      q('#copy').click()`)
    await wait('q("#copy").textContent==="Copied"')
    assert.equal(await js('delete navigator.clipboard;window.copied===q("#reference").textContent'),true)
    assert.equal(await js('q("#range").textContent'),'Places 999,951 – 1,000,000')
    await noOverflow()
    await mismatch(1000000)
    await js(million+'.click()')
    await wait('!!q("#stop")')
    await js('q("#reset").click()')
    await finished(50)
    assert.equal(await js('q("#digits").childElementCount'),0)
    await js('q("#tty textarea").focus()')
    await type('10000001')
    await key('Enter')
    await wait('q("#status").textContent.includes("Enter a whole number")')
    await type('78')
    await key('Enter')
    await finished(78)
    assert.equal(await js('submit("0");q("#count").validity.rangeUnderflow'),true)
    await wait('q("#status").textContent.includes("Enter a whole number")')
    await js('submit("100000")')
    await wait('!!q("#stop")')
    await js('q("#stop").click()')
    await wait('q("#status").textContent.includes("canceled")')
    await calc(360)
    await js('submit("100000")')
    await wait('!!q("#stop")')
    await js('q("#reset").click()')
    await finished(50)
    await mismatch(50)
    assert.deepEqual(errors,[])
    console.log(width,'px · Elm calculator, terminal, bounds, cancel, reset, mismatch passed')
  }
  await viewport(1360,860)
  await dom('Emulation.setTouchEmulationEnabled',{enabled:false})
  await navigate(url+'?fragment#native-benchmark')
  await finished(50)
  assert.equal(await js('q("#tty").matches(":focus-within")'),false)
  await js(`mockReply(worker=>worker.dispatchEvent(new ErrorEvent('error')));submit("1000000")`)
  await wait('q("#status").textContent.includes("Calculation failed")')
  assert.equal(await js('!q("#progress") && !!q("#controls") && !q("#reset").hidden'),true)
  await js('window.Worker=nativeWorker;q("#reset").click()')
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

  await dom('Emulation.setPageScaleFactor',{pageScaleFactor:1.5})
  await noOverflow()
  await dom('Emulation.setPageScaleFactor',{pageScaleFactor:1})
  const reload=new Promise(resolve=>events.set('Page.loadEventFired',resolve))
  await dom('Page.reload')
  await reload
  await wait('location.hash==="#native-benchmark" && !!q("#digits") && !q("#tty").contains(document.activeElement)')
  // Check the pinned adapter with the page's Ghostty runtime. These checks
  // include a blank-glyph negative control and reopening a fresh terminal.
  for(const deviceScaleFactor of [1,1.25,2]) {
    await dom('Emulation.setDeviceMetricsOverride',{width:1360,height:860,deviceScaleFactor,mobile:false})
    await frames()
    assert.equal(await js('devicePixelRatio'),deviceScaleFactor)
    await verifyRenderer(js)
  }
  await viewport(320,844)
  await dom('Emulation.setTouchEmulationEnabled',{enabled:true})
  await dom('Page.addScriptToEvaluateOnNewDocument',{source:'window.WebAssembly=undefined'})
  await navigate(url+'?fallback')
  await wait('q("#status").textContent.includes("unavailable")')
  assert.equal(await js('!!q("#example") && !q("#controls") && q("#example").textContent.includes("3.14159265358")'),true)
  await dom('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  await dom('Emulation.setScriptExecutionDisabled',{value:true})
  await navigate(url+'?static#native-benchmark')
  assert.equal(await js('document.querySelectorAll("tbody tr").length'),2)
  await noOverflow()
  assert.equal(await js('document.querySelector("#example").textContent.split("\\n")[1]'),expected.slice(0,52))
  assert.deepEqual(errors,[])
  console.log('No Wasm and no JavaScript fallbacks passed')
} finally {
  await send('Browser.close')
}

// Read actual pixels at an ASCII insertion index in the prompt. Ghostty
// rounds cell width up to whole CSS pixels at device scale factor one.
async function verifyCursor({dom,js,frames,key,type,finished,width,viewport}) {
  await js(`window.cellAt=(index)=>{
    const canvas=q('#tty canvas'), ctx=canvas.getContext('2d')
    const cell=Math.ceil(ctx.measureText('M').width)
    const cols=canvas.width/cell, rowHeight=canvas.height/8
    const row=1+Math.ceil(53/cols)+Math.floor((9+index)/cols)
    return [...ctx.getImageData(((9+index)%cols)*cell,row*rowHeight,1,1).data].slice(0,3)
  }`)
  const full=[255,198,0],bare=[25,53,73]
  const pixel=async(elapsed,index,expected)=>{
    await js(`window.now+=${elapsed};framesDone()`)
    const actual=await js(`cellAt(${index})`)
    assert.ok(actual.every((v,i)=>Math.abs(v-expected[i])<=2),
      'at '+width+'px, cursor '+index+' after '+elapsed+' ms painted '+actual+' expected '+expected)
  }
  const pulse=async()=>{
    await pixel(0,0,full)
    await pixel(250,0,[140,126,37])
    await pixel(250,0,bare)
    await pixel(250,0,[140,126,37])
    await pixel(250,0,full)
  }
  if(width>=800) await pulse()
  else await pixel(500,0,full)
  await js('q("#count").focus()')
  await pixel(500,0,full)
  await js('q("#tty").focus()')
  assert.notEqual(await js('getComputedStyle(q("#tty")).boxShadow'),'none')
  await pulse()
  await pixel(500,0,bare)
  await js('q("#count").focus()')
  await pixel(0,0,full)
  await js('q("#tty textarea").focus()')
  await pixel(0,0,full)
  await pixel(500,0,bare)
  await js(`Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>false})
    window.dispatchEvent(new Event('blur'))`)
  await pixel(0,0,full)
  await js("delete document.hasFocus;window.dispatchEvent(new Event('focus'))")
  await pixel(0,0,full)
  await dom('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
  await frames()
  await pixel(500,0,full)
  await dom('Emulation.setEmulatedMedia',{features:[]})
  await frames()
  await type('18')
  await pixel(0,2,full)
  await pixel(500,2,bare)
  await key('ArrowLeft')
  await pixel(0,1,full)
  await pixel(0,2,bare)
  await type('7')
  await pixel(0,2,full)
  await key('Home')
  await key('Backspace')
  await pixel(0,0,full)
  await key('End')
  await key('Delete')
  await pixel(0,3,full)
  await key('ArrowLeft')
  await key('Backspace')
  await pixel(0,1,full)
  await key('Delete')
  await pixel(0,1,full)
  await type('9')
  await key('Home')
  await key('ArrowRight')
  await type('7')
  await pixel(0,2,full)
  await key('Enter')
  await finished(179)
  await key('ArrowUp')
  await pixel(0,3,full)
  await key('ArrowDown')
  await pixel(0,0,full)
  const paste=text=>js(`(()=>{
    const data=new DataTransfer()
    data.setData('text/plain',${JSON.stringify(text)})
    q('#tty textarea').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))
  })()`)
  // A pasted line break must neither execute the prefix nor submit the count.
  const request=await js('q("#status").dataset.request')
  await paste('./pi             1\r\n73\n')
  await frames()
  assert.equal(await js('q("#status").dataset.request'),request)
  await key('ArrowLeft')
  await pixel(0,19,full)
  if(width===320) {
    await viewport(1120,860)
    await frames()
    await pixel(0,19,full)
    await viewport(320,844)
    await frames()
    await pixel(0,19,full)
  }
  await js('q("#count").focus();q("#tty textarea").focus()')
  await pixel(0,19,full)
  await key('Enter')
  await frames()
  await finished(173)
  await type('18')
  await key('ArrowLeft')
  await pixel(0,1,full)
  await paste('7')
  await pixel(0,2,full)
  await key('Enter')
  await finished(178)
  await js('q("#count").focus();q("#count").select()')
  await type('179')
  await key('Enter')
  await frames()
  await finished(179)
}
