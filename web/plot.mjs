// @big_o {"function":"plot::draw","id":"paths","n":"digits","work":"line segments","model":"O(min(n,50))"}
export function draw(digits) {
  const sample = digits.slice(-50)
  const colors = ['#c23518','#007b78','#275eac','#8348a0','#a64918']
  const point = (d,r) => {
    const angle = d*Math.PI/5
    return [160 + r*Math.sin(angle),160 - r*Math.cos(angle)].map(x => x.toFixed(2)).join(' ')
  }
  let svg = '<svg viewBox="0 0 320 320" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Decimal path '+sample+'"><circle cx="160" cy="160" r="125" fill="#faf9f3" stroke="#719a92"/>'
  for(let i=0;i<100;i++) {
    svg += '<path d="M'+point(i/10,125)+' L'+point(i/10,i%10?129:134)+'" stroke="#60958e"/>'
  }
  for(let i=sample.length-1;i>0;i--) {
    const a=sample[i-1], b=sample[i]
    const curve = a===b ? 'C'+point(+a-.8,80)+' '+point(+a+.8,80) : 'Q'+point(i%10,25)
    svg+='<path d="M'+point(a,125)+' '+curve+' '+point(b,125)+'" stroke="'+colors[(i-1)%5]+'" fill="none" stroke-width="'+(i<4?2.8:1.5)+'" opacity="'+(i<4?1:.54)+'"/>'
  }
  for(let d=0;d<10;d++){
    const [x,y]=point(d,125).split(' '), [tx,ty]=point(d,147).split(' ')
    svg+='<circle cx="'+x+'" cy="'+y+'" r="5" fill="'+(String(d)===sample[0]?'#bf4122':'#193549')+'"/><text x="'+tx+'" y="'+ty+'" text-anchor="middle" dy=".34em" font-family="monospace" font-weight="bold" font-size="17" fill="#193549">'+d+'</text>'
  }
  return svg+'</svg>'
}
