import {move,step,course,distance} from './engine.js'
import {MAX_GAP,recorded} from './observed.js'
const $=id=>document.getElementById(id)
const cities=[
 ['Seattle',47.6,-122.33],['Portland',45.52,-122.67],['San Francisco',37.77,-122.42],['Los Angeles',34.05,-118.24],['Las Vegas',36.17,-115.14],['Phoenix',33.45,-112.07],['Denver',39.74,-104.99],['Salt Lake City',40.76,-111.89],['Dallas',32.78,-96.8],['Houston',29.76,-95.37],['Minneapolis',44.98,-93.27],['Chicago',41.88,-87.63],['St. Louis',38.63,-90.2],['Atlanta',33.75,-84.39],['Miami',25.76,-80.19],['Charlotte',35.22,-80.84],['New York',40.71,-74],['Boston',42.36,-71.05],['Washington',38.9,-77.04],['Detroit',42.33,-83.05],['Kansas City',39.1,-94.58],['Nashville',36.16,-86.78],['New Orleans',29.95,-90.07],['Toronto',43.65,-79.38],['Anchorage',61.2,-149.9],['Honolulu',21.3,-157.86],
 ['Boise',43.62,-116.2],['Reno',39.53,-119.8],['Albuquerque',35.08,-106.65],['El Paso',31.76,-106.48],['Memphis',35.15,-90.05],['San Diego',32.72,-117.16],['San Antonio',29.42,-98.49],['Oklahoma City',35.47,-97.52],['Cleveland',41.5,-81.69],['Orlando',28.54,-81.38],['Cincinnati',39.1,-84.51],['Billings',45.78,-108.5],['Indianapolis',39.77,-86.16],['Portland',43.66,-70.25],['Philadelphia',39.95,-75.17],['Austin',30.27,-97.74],['Omaha',41.26,-95.93],['Pittsburgh',40.44,-80],['Raleigh',35.78,-78.64],['Tampa',27.95,-82.46],['Spokane',47.66,-117.43],['Jacksonville',30.33,-81.66]
]
const D=Math.PI/180,n=.602837,c=1.34918,r0=Math.sqrt(c-2*n*Math.sin(38*D))/n
function project(lat,lon){
  const a=((lon+96+540)%360-180)*D*n,r=Math.sqrt(c-2*n*Math.sin(lat*D))/n
  return [r*Math.sin(a)*3440,(r*Math.cos(a)-r0)*3440]
}
const shape=new Path2D('M0 -10 Q1.45 -9.6 1.4 -6 L1.45 -2.5 8 2.1 8 3.7 1.3 1.5 1 6 3.3 8 3.3 9 0 8.35 -3.3 9 -3.3 8 -1 6 -1.3 1.5 -8 3.7 -8 2.1 -1.45 -2.5 -1.4 -6 Q-1.45 -9.6 0 -10')
export function setupMap(data,state,select){
  const canvas=$('nationalTraffic'),base=$('base'),ctx=canvas.getContext('2d'),bg=base.getContext('2d')
  let W,H,s,stacked,x=0,y=0,z=1,marks=[],drag,hover,raf
  const layers={Cities:true,'Conflict labels':true,'Flight trails':true,Restrictions:true,'ARTCC boundaries':false,Airways:false,Waypoints:false,Winds:false}
  const geo={}
  function path(lines,reverse=false){
    const p=new Path2D()
    for(const line of lines){
      let last
      for(const pair of line){
        const [a,b]=reverse?project(...pair):project(pair[1],pair[0])
        if(!last||Math.abs(last-a)>3000)p.moveTo(a,b);else p.lineTo(a,b)
        last=a
      }
    }
    return p
  }
  for(const k of ['land','us','lakes'])geo[k]=path(data.map[k].flat())
  geo.borders=path(data.map.borders)
  geo.centers=path(Object.values(data.nav.centers),true)
  geo.airways=path(data.nav.airways.flatMap(([id,a,b,gap])=>{
    const A=data.nav.fixes[a],B=data.nav.fixes[b]
    return A?.length===1&&B?.length===1&&gap!=='Y'&&Math.abs(A[0][1]-B[0][1])<18?[[A[0],B[0]]]:[]
  }),true)
  const points=Object.entries(data.nav.fixes).flatMap(([name,list])=>list.map(p=>[...project(...p),name]))
  const xy=(lat,lon)=>{const [u,v]=project(lat,lon);return [W/2+x+u*s,H/2+y+v*s]}
  function resize(){
    if(!canvas.clientWidth)return
    stacked=state.split&&canvas.clientWidth<760
    W=canvas.clientWidth/(state.split&&!stacked?2:1)
    H=canvas.clientHeight/(stacked?2:1)
    const d=Math.min(2,devicePixelRatio)
    for(const el of [base,canvas]){
      el.width=canvas.clientWidth*d;el.height=canvas.clientHeight*d;el.getContext('2d').setTransform(d,0,0,d,0,0)
    }
    render()
  }
  function render(){
    if(!canvas.clientWidth)return
    s=Math.min(W/2830,H/1690)*z
    bg.clearRect(0,0,canvas.clientWidth,canvas.clientHeight);bg.save();bg.beginPath();bg.rect(0,0,W,H);bg.clip()
    bg.fillStyle='#10161d';bg.fillRect(0,0,W,H)
    bg.save();bg.translate(W/2+x,H/2+y);bg.scale(s,s)
    function fill(k,color){bg.fillStyle=color;bg.fill(geo[k],'nonzero')}
    function stroke(k,color,w){bg.lineWidth=w/s;bg.strokeStyle=color;bg.stroke(geo[k])}
    fill('land','#182129');stroke('land','#294056',.8)
    fill('us','#202e3a');stroke('us','#49657a',1)
    stroke('borders','#405c72',.8)
    fill('lakes','#10161d');stroke('lakes','#30495e',.8)
    if(layers.Airways)stroke('airways','#538bb679',.65)
    if(layers['ARTCC boundaries']){bg.setLineDash([4/s,4/s]);stroke('centers','#91b4ff',1);bg.setLineDash([])}
    bg.restore()
    bg.fillStyle='#80b0dc21'
    for(let i=(x+W/2)%23;i<W;i+=23)for(let j=(y+H/2)%23;j<H;j+=23)bg.fillRect(i,j,1,1)
    if(layers.Waypoints){
      bg.fillStyle='#85b9e89c';bg.font='10px "IBM Plex Mono"'
      for(const [u,v,name] of points){
        let a=u*s+W/2+x,b=v*s+H/2+y
        if(a<0||b<0||a>W||b>H)continue
        bg.fillRect(a,b,z<3?1:2,z<3?1:2)
        if(z>13)bg.fillText(name,a+3,b)
      }
    }
    if(layers.Cities){
      bg.textAlign='center'
      bg.font='500 '+(z>1.5?12:W>850?11:10)+'px "IBM Plex Sans"'
      for(const [name,lat,lon] of cities.slice(0,z>1.35?cities.length:W>700?26:14)){
        const [a,b]=xy(lat,lon)
        bg.fillStyle='#7793ac';bg.beginPath();bg.arc(a,b,1.9,0,7);bg.fill()
        bg.fillStyle='#a0b4c9';bg.strokeStyle='#12263eee';bg.lineWidth=3;bg.strokeText(name,a,b+14);bg.fillText(name,a,b+14)
      }
      bg.font='500 12px "IBM Plex Sans"';bg.fillStyle='#7897b384'
      for(const [title,lat,lon] of [['Canada',51.2,-100],['Mexico',26.4,-104],['Gulf of Mexico',25.9,-89.7]])bg.fillText(title,...xy(lat,lon))
    }
    if(layers.Restrictions)for(const zone of state.env.zones){
      bg.strokeStyle='#ff81989c';bg.fillStyle='#ef567326';bg.lineWidth=1.2;bg.setLineDash([3,2]);bg.beginPath()
      if(zone.radius)bg.arc(...xy(zone.lat,zone.lon),zone.radius*s,0,7)
      else for(const ring of zone.rings)ring.forEach(([lon,lat],i)=>bg[i?'lineTo':'moveTo'](...xy(lat,lon)))
      bg.fill('evenodd');bg.stroke();bg.setLineDash([])
    }
    if(layers.Winds&&!state.split){
      const cells=new Set()
      for(const f of state.flights){
        const [a,b]=xy(f.lat,f.lon),cell=Math.floor(a/75)+'/'+Math.floor(b/64)
        if(cells.has(cell))continue
        const [u,v]=f.wind
        if(Math.hypot(u,v)<.1)continue
        cells.add(cell);bg.save();bg.translate(a+16,b-15);bg.rotate(Math.atan2(-v,u));bg.strokeStyle='#5edaaa';bg.lineWidth=1.4;bg.stroke(new Path2D('M-8 0H8L4 -4M8 0L4 4'));bg.restore()
      }
    }
    const nm=[.25,.5,1,2,5,10,20,50,100,200,500,1000].filter(n=>n*s<85).pop()||.25
    $('scale').textContent=nm+' NM';$('scale').style.width=nm*s+'px'
    bg.restore()
    if(state.split){
      const d=base.width/canvas.clientWidth
      bg.drawImage(base,0,0,W*d,H*d,stacked?0:W,stacked?H:0,W,H)
    }
    draw()
  }
  function flightLabel(a,b,text,color){
    let x=a+12,y=b-32
    if(x+text.length*7+12>W)x=a-text.length*7-20
    if(y<4)y=b+22
    if(layers.Cities&&cities.some(([,lat,lon])=>{
      const [u,v]=xy(lat,lon)
      return Math.abs(u-x-24)<55&&Math.abs(v+10-y-10)<16
    }))y=y<b?b+22:b-32
    label(x,y,text,color)
  }
  function label(a,b,text,color){
    ctx.font='500 11px "IBM Plex Mono"';ctx.textAlign='left'
    const w=ctx.measureText(text).width+12
    ctx.fillStyle='#0b1829ed';ctx.strokeStyle=color+'96';ctx.lineWidth=.9
    ctx.beginPath();ctx.roundRect(a,b,w,20,4);ctx.fill();ctx.stroke()
    ctx.fillStyle=color;ctx.fillText(text,a+6,b+14)
  }
  let cachedPath
  function projected(f){
    if(cachedPath?.flight===f&&cachedPath.cmd===f.cmd&&state.t-cachedPath.t<12&&cachedPath.t<=state.t)
      return cachedPath.points.filter(q=>q.t>state.t)
    const sim={...f},points=[]
    const horizon=f.path.length?36000:480
    for(let t=0;t<horizon&&!sim.arrived&&!sim.stationary;){
      const k=sim.k
      const dt=sim.path.length?2:5
      step(sim,dt,state.t+t,state.env,true)
      t+=dt
      if(k!==sim.k&&!sim.stationary){
        const fix=f.path[k]
        if(fix&&distance(sim,{lat:fix[1],lon:fix[2]})<.5)points.push({lat:fix[1],lon:fix[2],t:state.t+t})
      }
      points.push({lat:sim.lat,lon:sim.lon,t:state.t+t})
    }
    cachedPath={flight:f,cmd:f.cmd,t:state.t,points}
    return points
  }
  function pastRoute(f){
    const line=[]
    for(const q of [...f.past,...f.trail.map(([lat,lon])=>({lat,lon}))]){
      const prev=line.at(-1)
      if(prev){
        const nm=distance(prev,q)
        if(nm>10){
          const h=course(prev,q)
          for(let i=10;i<nm;i+=10)line.push(move(prev,h,i))
        }
      }
      line.push(q)
    }
    return line
  }
  function visualPose(f,seconds){
    if(!seconds||f.arrived||f.stationary)return f
    const copy={...f}
    for(let d=0;d<seconds;d+=2)step(copy,Math.min(2,seconds-d),state.t+d,state.env,true)
    return copy
  }
  function draw(seconds=0){
    if(!canvas.clientWidth)return
    ctx.clearRect(0,0,canvas.clientWidth,canvas.clientHeight)
    ctx.save();ctx.beginPath();ctx.rect(0,0,W,H);ctx.clip()
    const sel=state.selected,alerts=new Set(state.pairs.flatMap(p=>[p.a,p.b]))
    const simColor='#72b69a',amber='#dbb16a'
    if(sel){
      const pts=sel.path.map(p=>xy(p[1],p[2]))
      const pose=visualPose(sel,seconds),cur=xy(pose.lat,pose.lon)
      for(const past of [true,false]){
        const trace=(past?pastRoute(sel):projected(sel)).map(p=>xy(p.lat,p.lon))
        const line=past?[...trace,cur]:[cur,...trace]
        ctx.beginPath();line.forEach(p=>ctx.lineTo(...p))
        ctx.setLineDash(past?[5,4]:[]);ctx.strokeStyle=past?'#72b69aaa':simColor;ctx.lineWidth=past?1.8:2.1
        ctx.stroke();ctx.setLineDash([])
      }
      let last=-100
      pts.forEach(([a,b],i)=>{
        const end=!i||i===pts.length-1
        if(!end&&Math.abs(a-last)<14&&z<2)return
        last=a;ctx.lineWidth=1.6;ctx.strokeStyle=simColor;ctx.fillStyle='#102438';ctx.beginPath();ctx.arc(a,b,end?4.5:2.5,0,7);ctx.fill();ctx.stroke()
        if(!end&&z>3)label(a-18,b+8,sel.path[i][0],simColor)
      })
    }
    marks=[]
    const active=state.flights.slice().sort((a,b)=>Number(alerts.has(a))-Number(alerts.has(b)))
    if(sel){active.splice(active.indexOf(sel),1);active.push(sel)}
    for(const f of active){
      if(state.split&&(f.arrived||f.stationary))continue
      const pose=visualPose(f,seconds),[a,b]=xy(pose.lat,pose.lon)
      if(a< -16||a>W+16||b< -16||b>H+16)continue
      const chosen=f===sel,alert=alerts.has(f),color=chosen?simColor:f.arrived?'#8593a5':alert?amber:'#b7c9ce'
      const scale=(chosen?1.23:alert?.99:Math.min(1.1,(state.flights.length>700?.44:.73)+Math.log2(z)*.16))*(W<700?.82:1)
      const ahead=move(pose,pose.track,1),[u,v]=xy(ahead.lat,ahead.lon)
      ctx.save();ctx.translate(a,b);ctx.rotate(Math.atan2(u-a,b-v))
      if(alert||chosen){
        ctx.beginPath();ctx.arc(0,0,chosen?17:13,0,7);ctx.fillStyle=color+'1f';ctx.fill();ctx.strokeStyle=color+(chosen?'c9':'77');ctx.lineWidth=1;ctx.stroke()
      }
      if((state.flights.length<700||z>2)&&layers['Flight trails']&&!f.arrived&&(W>=700||z>1.5)){
        ctx.fillStyle=color+'4d';ctx.fillRect(-.7,4,1.4,25)
      }
      ctx.scale(scale,scale);ctx.fillStyle=color;ctx.strokeStyle='#0a1a2b';ctx.lineWidth=1.7;ctx.stroke(shape);ctx.fill(shape);ctx.restore()
      marks.push({a,b,f})
    }
    if(sel?.path.length){
      for(const p of [sel.path[0],sel.path.at(-1)]){
        const [a,b]=xy(p[1],p[2])
        label(a-18,b+9,p[0],simColor)
      }
    }
    for(const {a,b,f} of marks)if(sel===f||(state.pairs.length<15||z>3)&&(W>700||z>1.5)&&layers['Conflict labels']&&state.pairs.some(p=>p.a===f)&&!state.pairs.some(p=>p.a===f&&p.b===sel)){
      const color=f===sel?simColor:amber
      flightLabel(a,b,f.call,color)
    }
    ctx.restore()
    if(state.split)drawRecorded(sel,seconds)
  }
  function drawRecorded(sel,seconds){
    const time=state.t+seconds
    const observation=f=>seconds?recorded(data.observed[f.id],time):state.byId.get(f.id).obs
    const dx=stacked?0:W,dy=stacked?H:0,recordColor='#82b5d8'
    ctx.save();ctx.translate(dx,dy);ctx.beginPath();ctx.rect(0,0,W,H);ctx.clip()
    if(sel){
      const points=data.observed[sel.id].points
      const curr=observation(sel)
      for(const past of [true,false]){
        ctx.beginPath()
        for(let i=1;i<points.length;i++){
          const a=points[i-1],b=points[i]
          if(b[0]-a[0]>MAX_GAP||(past?a[0]>time:b[0]<time))continue
          const at=past&&b[0]>time,from=!past&&a[0]<time
          ctx.moveTo(...(from?xy(curr.lat,curr.lon):xy(a[1],a[2])))
          ctx.lineTo(...(at?xy(curr.lat,curr.lon):xy(b[1],b[2])))
        }
        ctx.lineWidth=2;ctx.setLineDash(past?[5,4]:[]);ctx.strokeStyle=past?'#82b5d8b5':recordColor
        ctx.stroke();ctx.setLineDash([])
      }
      for(const [p,name] of [[points[0],sel.origin],[points.at(-1),sel.dest]]){
        const [a,b]=xy(p[1],p[2])
        ctx.beginPath();ctx.arc(a,b,4,0,7);ctx.strokeStyle=recordColor;ctx.stroke();label(a-18,b+9,name,recordColor)
      }
    }
    const list=sel?[...state.flights.filter(f=>f!==sel),sel]:state.flights
    for(const f of list){
      const obs=observation(f)
      if(obs.status!=='Airborne')continue
      const [a,b]=xy(obs.lat,obs.lon)
      if(a< -15||a>W+15||b< -15||b>H+15)continue
      const chosen=f===sel,next=move(obs,obs.track,1),[u,v]=xy(next.lat,next.lon)
      ctx.save();ctx.translate(a,b);ctx.rotate(Math.atan2(u-a,b-v))
      if(chosen){ctx.beginPath();ctx.arc(0,0,16,0,7);ctx.fillStyle='#82b5d832';ctx.fill();ctx.strokeStyle=recordColor;ctx.stroke()}
      const size=chosen?1.15:Math.min(1.1,.73+Math.log2(z)*.16)*(W<700?.82:1)
      ctx.scale(size,size);ctx.fillStyle=chosen?recordColor:'#a5cbf5';ctx.strokeStyle='#0a1a2b';ctx.lineWidth=1.7;ctx.stroke(shape);ctx.fill(shape);ctx.restore()
      marks.push({a:a+dx,b:b+dy,f,obs})
      if(chosen)flightLabel(a,b,f.call,recordColor)
    }
    ctx.restore()
  }
  function queue(){if(!raf)raf=requestAnimationFrame(()=>{raf=null;render()})}
  function zoom(factor,a=W/2,b=H/2){
    const k=Math.max(.24,Math.min(500,z*factor))/z
    x=(x+W/2-a)*k+a-W/2;y=(y+H/2-b)*k+b-H/2;z*=k;queue()
  }
  function focus(f,level=z){
    z=level;s=Math.min(W/2830,H/1690)*z
    const [a,b]=project(f.lat,f.lon);x=-a*s;y=-b*s;render()
  }
  function reveal(f){
    const [a,b]=xy(f.lat,f.lon)
    if(a<25||b<45||a>W-35||b>H-25||!state.split&&a<340&&b>H-200)focus(f)
  }
  const hit=e=>marks.filter(m=>Math.hypot(m.a-e.offsetX,m.b-e.offsetY)<13)
    .sort((a,b)=>Math.hypot(a.a-e.offsetX,a.b-e.offsetY)-Math.hypot(b.a-e.offsetX,b.b-e.offsetY))[0]
  canvas.onkeydown=e=>{
    if(e.key==='+'||e.key==='=')zoom(1.5)
    else if(e.key==='-')zoom(1/1.5)
    else if(e.key.startsWith('Arrow')){
      x+=((e.key==='ArrowLeft')-(e.key==='ArrowRight'))*50
      y+=((e.key==='ArrowUp')-(e.key==='ArrowDown'))*50
      queue()
    }else return
    e.preventDefault()
  }
  canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY,x,y];canvas.setPointerCapture(e.pointerId);$('tip').hidden=true}
  canvas.onpointermove=e=>{
    if(drag){x=drag[2]+e.clientX-drag[0];y=drag[3]+e.clientY-drag[1];canvas.style.cursor='grabbing';queue();return}
    hover=hit(e);canvas.style.cursor=hover?'pointer':'grab'
    const el=$('tip');el.hidden=!hover
    if(hover){const p=hover.obs||hover.f;el.textContent=hover.f.call+' · '+(p.alt==null?'—':Math.round(p.alt).toLocaleString())+' ft · '+(p.gs==null?'—':Math.round(p.gs))+' kt';el.style.left=Math.min(canvas.clientWidth-225,e.offsetX+16)+'px';el.style.top=Math.max(5,e.offsetY-42)+'px'}
  }
  canvas.onpointerleave=()=>$('tip').hidden=true
  canvas.onpointercancel=()=>drag=null
  canvas.onpointerup=e=>{if(drag&&Math.hypot(e.clientX-drag[0],e.clientY-drag[1])<4)select(hit(e)?.f);drag=null;canvas.style.cursor='grab'}
  canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(-Math.sign(e.deltaY)*Math.min(.35,Math.abs(e.deltaY)*.006)),e.offsetX%W,e.offsetY%H)}
  $('plus').onclick=()=>zoom(1.55);$('minus').onclick=()=>zoom(1/1.55)
  $('recenter').onclick=()=>{x=y=0;z=1;render()}
  $('expand').onclick=()=>document.body.classList.toggle('wide')
  $('layers').onclick=()=>$('layerList').hidden=!$('layerList').hidden
  for(const k of Object.keys(layers)){
    const label=document.createElement('label');label.innerHTML='<input type="checkbox">'+k
    label.firstChild.checked=layers[k];label.firstChild.onchange=e=>{layers[k]=e.target.checked;render()}
    $('layerList').append(label)
  }
  new ResizeObserver(resize).observe(canvas);resize()
  return {draw,render,focus,reveal,resize}
}
