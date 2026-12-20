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
