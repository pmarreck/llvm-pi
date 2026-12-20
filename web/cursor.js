// Paint over the pi prompt's native cell, preserving the character below it.
function attachCursor(term,host) {
  const renderer=term.renderer, ctx=renderer.ctx
  const original=renderer.renderCursor
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  const abort=new AbortController()
  let start=performance.now(), active=false, lastX, lastY
  const sync=()=>{
    active=!motion.matches && !document.hidden && document.hasFocus() && host.contains(document.activeElement)
    start=performance.now()
  }
  for(const [obj,events] of [[host,['focusin','focusout']],[window,['focus','blur']],[document,['visibilitychange']],[motion,['change']]])
    for(const event of events) obj.addEventListener(event,sync,{signal:abort.signal})
  sync()
  renderer.renderCursor=function(x,y) {
    const now=performance.now()
    if(x!==lastX || y!==lastY) {
      lastX=x;lastY=y;start=now
    }
    const u=active?Math.abs(1-((now-start)%1000)/500):1
    const strength=u*u*(3-2*u)
    const {width,height}=this.metrics
    const cell=this.currentBuffer.getLine(y)?.[x]
    ctx.save()
    ctx.fillStyle='#193549'
    ctx.fillRect(x*width,y*height,width,height)
    if(cell) {
      this.renderCellBackground(cell,x,y)
      this.renderCellText(cell,x,y)
    }
    ctx.globalAlpha=strength
    original.call(this,x,y)
    if(cell?.codepoint) this.renderCellText({...cell,fg_r:25,fg_g:53,fg_b:73},x,y)
    ctx.restore()
  }
  return ()=>{abort.abort();renderer.renderCursor=original}
}
