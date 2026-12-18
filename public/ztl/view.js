import {enrich} from './benchmark.js'
import {openBenchmark} from './benchmark-view.js'
import {trialBank} from './trial.js'
import {displayPath,restoreStops} from './motion.js'
import {scoreboard} from './scoreboard.js'
import {playbackControl} from './pace.js'
import {install} from './hybrid.js'
import {setup} from './llm.js'
import {sample,displaySample,clock} from './sample.js'
const $=id=>document.getElementById(id),fmt=x=>x.toLocaleString('en-US')
const clean=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const icon=name=>'<svg aria-hidden="true"><use href="/icons.svg#'+name+'"/></svg>'
const keys=['real','sim'],colors=['#64bdff','#55e6bf']
async function read(file){
 const res=await fetch('/ztl/'+file+'.json')
 if(!res.ok)throw Error(file)
 return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json()
}
async function start(){
const [{flights,airports,ring,stats,counts,log},map,compiled]=await Promise.all([read('region'),fetch('/data/map.json').then(r=>r.json()),fetch('/ztl/hybrid.json').then(r=>r.json())])
const cadence=await fetch('/ztl/cadence.json').then(r=>r.json())
let next=0,done=0
async function load(){
 while(next*500<flights.length){
  const i=next++,[paths,extra]=await Promise.all([read('paths'+i),read('reports'+i)])
  const block=flights.slice(i*500,i*500+paths.length)
  paths.forEach(([real,sim],j)=>Object.assign(block[j],{real,legacy:real,sim}))
  enrich(block,extra,i*500).forEach(({real},j)=>block[j].observed=real)
  done+=paths.length;$('loading').textContent='Loading paired tracks · '+Math.round(done/flights.length*100)+'%'
 }
}
await Promise.all(Array.from({length:4},load))
restoreStops({flights,log,stats,counts})
// Preserve the controller input and initial-state identity of saved decisions.
for(const f of flights){
 f.real=f.observed;delete f.observed
 f.markers=cadence.markers[f.id]||[]
}
const visiblePath=(f,key)=>displayPath(f[key],key==='real')
let showPoints=true
const playback=playbackControl('atlanta')
playback.bind($('speed'))
const featuredTime=12*3600+30*60+50
let t=featuredTime,playing=false,selected=null,full=false,lat=34.3,lon=-84.05,zoom=1,dirty=true
const fields=Object.entries(airports),buckets=Array.from({length:1440},()=>[])
for(const f of flights){
 f.search=(f.call+' '+f.hex).toUpperCase()
 for(let i=Math.floor(f.times[0]/60);i<=Math.floor(Math.max(f.times[1],f.times[3])/60)&&i<1440;i++)buckets[i].push(f)
 for(const [key,p] of [[f.origin[0],f.real[0]],[f.dest[0],f.real.at(-1)]]){
  if(f.stationary||p[3]!=null||!airports[key])continue
  const a=airports[key];a.events??=[];a.events.push([p===f.real[0]?p[0]:f.real.findLast(x=>x[3]!=null)[0],f])
 }
}
$('airport').add(new Option('Airport detail',''))
for(const [id,a] of fields.sort((a,b)=>(b[1].events?.length||0)-(a[1].events?.length||0)||a[0].localeCompare(b[0]))){
 a.events?.sort((a,b)=>a[0]-b[0])
 $('airport').add(new Option(id+' · '+(a.events?.length||0)+' movements',id))
}
const landingErrors=[]
const groundFields=fields.filter(([,a])=>a.events?.length)
for(const f of flights){
 const errors=[]
 for(let t=f.times[0];t<=Math.min(f.times[1],f.times[3]);t+=30){
  const a=sample(f.real,t),b=sample(f.sim,t)
  if(a[3]!=null&&b[3]!=null)errors.push(Math.hypot((a[1]-b[1])*60,(a[2]-b[2])*49.5))
 }
 if(errors.length)f.error=errors.reduce((a,b)=>a+b,0)/errors.length
 if(!f.stationary&&f.real.at(-1)[3]==null&&f.sim.at(-1)[3]==null){
  f.delta=f.sim[f.sim.findLastIndex(p=>p[3]!=null)+1][0]-f.real[f.real.findLastIndex(p=>p[3]!=null)+1][0]
  landingErrors.push(Math.abs(f.delta))
 }
}
const planes=new Path2D('M0 -9 Q1.4 -9 1.5 -2 L7 2 V4 L1.3 2 L1 6 L3 8 V9 L0 8 L-3 9 V8 L-1 6 L-1.3 2 L-7 4 V2 L-1.5 -2 Q-1.4 -9 0 -9')
// Rasterize the fixed aircraft shape once. Rotate and translate at subpixel
// precision each frame without tessellating hundreds of paths on both maps.
const world={flights,airports,ring,log}
install(world,compiled)
// A delayed exit must never add extra observations to the reference arm.
for(const f of flights)f.benchmarkEnd=Math.min(f.real.at(-1)[0],f.sim.at(-1)[0])
for(const p of compiled.plans)if(p.delay){
 const f=flights[p.id]
 for(let i=Math.floor(f.times[0]/60);i<=Math.floor(f.times[3]/60);i++)if(!buckets[i].includes(f))buckets[i].push(f)
}
const sprites=new Map()
function sprite(color){
 if(!sprites.has(color)){
  const img=document.createElement('canvas')
  img.width=img.height=72
  const c=img.getContext('2d')
  c.translate(36,36);c.scale(3,3);c.fillStyle=color
  c.strokeStyle='#07121f';c.lineWidth=1.4;c.stroke(planes);c.fill(planes)
  sprites.set(color,img)
 }
 return sprites.get(color)
}
const panels=keys.map((key,j)=>{
 const box=document.createElement('article')
 box.innerHTML='<div class="title">'+icon(j?'route':'satellite')+(j?'Simulated':'Recorded ADS-B')+'<span class="live"></span></div><div class="metrics"></div><div class="chart"><canvas></canvas><div class="zoom"><button aria-label="Zoom in">'+icon('plus')+'</button><button aria-label="Zoom out">'+icon('minus')+'</button></div><div class="note"></div></div>'
 $('maps').append(box)
 const canvas=box.querySelector('canvas'),ctx=canvas.getContext('2d'),base=document.createElement('canvas')
 const panel={key,j,box,canvas,ctx,base}
 const buttons=box.querySelectorAll('button')
 buttons[0].onclick=()=>scale(1.8);buttons[1].onclick=()=>scale(1/1.8)
 canvas.onwheel=e=>{e.preventDefault();scale(Math.exp(-e.deltaY*.002),panel,e.offsetX,e.offsetY)}
 let drag
 canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY,lat,lon];canvas.setPointerCapture(e.pointerId)}
 canvas.onpointermove=e=>{
  if(!drag){
   if(!j&&selected&&showPoints){
    let best=7,hit
    for(const list of [selected.real,selected.markers])for(const r of list){
     const [x,y]=panel.xy(r[1],r[2]),d=Math.hypot(x-e.offsetX,y-e.offsetY)
     if(d<best){hit=r;best=d}
    }
    if(hit){
     canvas.title=selected.call+' · '+new Date(hit[0]*1000).toISOString().slice(11,23)+' UTC · '+hit[1]+', '+hit[2]+' · '+(typeof hit[3]==='string'?hit[3]:hit[3]==null?'Ground':hit[3]+' ft')
     return
    }
   }
   canvas.title=nearest(e)?.call||'Drag to pan · scroll to zoom';return
  }
  lat=drag[2]+(e.clientY-drag[1])/panel.k/60;lon=drag[3]-(e.clientX-drag[0])/panel.k/49.5;dirty=true
 }
 function nearest(e){
  let d=16,best
  for(const [x,y,f] of panel.hits){const r=Math.hypot(e.offsetX-x,e.offsetY-y);if(r<d){best=f;d=r}}
  return best
 }
 canvas.onpointerup=e=>{
  if(drag&&Math.hypot(e.clientX-drag[0],e.clientY-drag[1])<5)select(nearest(e))
  drag=null
 }
 canvas.onpointercancel=()=>drag=null
 return panel
})
for(const el of document.querySelectorAll('[data-icon]'))el.outerHTML=icon(el.dataset.icon)
function scale(f,p,x,y){
 const z=Math.min(1800,Math.max(.75,zoom*f))
 if(p){lon+=(x-p.w/2)*(1-zoom/z)/p.k/49.5;lat-=(y-p.h/2)*(1-zoom/z)/p.k/60}
 zoom=z;dirty=true
}
function background(p){
 const w=p.canvas.clientWidth,h=p.canvas.clientHeight,d=devicePixelRatio
 p.w=w;p.h=h;p.k=Math.min(w/460,h/400)*zoom
 const k=p.k
 for(const c of [p.canvas,p.base]){c.width=w*d;c.height=h*d}
 const c=p.base.getContext('2d');c.scale(d,d)
 const sea=c.createRadialGradient(w*.48,h*.48,0,w*.5,h*.5,Math.max(w,h)*.8)
 sea.addColorStop(0,'#14263b');sea.addColorStop(1,'#08111d')
 c.fillStyle=sea;c.fillRect(0,0,w,h)
 c.fillStyle='#203145'
 for(let x=12;x<w;x+=24)for(let y=12;y<h;y+=24)c.fillRect(x,y,1,1)
 const xy=p.xy=(y,x)=>[w/2+(x-lon)*49.5*k,h/2-(y-lat)*60*k]
 function line(pts,color,width=1,fill=false){
  c.beginPath()
  for(const pt of pts)c.lineTo(...xy(...pt))
  if(fill){c.closePath();c.fillStyle=fill;c.fill()}
  if(color){c.strokeStyle=color;c.lineWidth=width;c.stroke()}
 }
 line(ring,p.j?'#3f837f':'#417ca4',1.5,p.j?'#112b36':'#122940')
 for(const border of map.borders)line(border.map(([x,y])=>[y,x]),'#30465a')
 c.font='10px Mono'
 if(zoom<12){
  c.setLineDash([4,6])
  line([[34,-87.8],[34,-80.2]],'#3a5569');line([[31.6,-84],[36.8,-84]],'#3a5569')
  c.setLineDash([])
  for(const [s,y,x] of [['NW',35.6,-86],['NE',35.6,-82.6],['SW',32.7,-86],['SE',32.7,-82.6]]){
   c.fillStyle='#698299';c.fillText('ZTL '+s,...xy(y,x))
  }
 }
 for(const [id,a] of fields){
  const [x,y]=xy(...a.p)
  if(x< -4*k||y< -4*k||x>w+4*k||y>h+4*k)continue
  if(k<28){
   if(k<4&&!['KATL','KCLT','KBHM','KCHA','KGSP','KHSV','KCAE','KTYS','KAVL','KCSG','KAHN','KMGM'].includes(id))continue
   if(k<10&&a.size==='small_airport')continue
   c.fillStyle='#aac1d8';c.fillRect(x-2,y-2,4,4)
   if(k>1.5||['KATL','KCLT','KBHM','KCHA','KCAE','KTYS'].includes(id))c.fillText(id,x+5,y-4)
   continue
  }
  for(const [kind,name,poly] of a.surface||[])line(poly,null,0,kind==='Taxiway'?'#495f72':kind==='Apron'?'#283b4c':'#788797')
  for(const [name,pts] of a.lines||[]){
   line(pts,'#516678',Math.max(1,k*.009));line(pts,'#d4b471',.7)
   if(k>220&&name&&pts.length>3){c.fillStyle='#fade91';c.fillText(name,...xy(...pts[pts.length>>1]))}
  }
  for(const [l,r,y1,x1,y2,x2,width] of a.extra||a.run){
   const ends=[[y1,x1],[y2,x2]]
   line(ends,'#7b899b',Math.max(2,width*k/6076));c.setLineDash([5,5]);line(ends,'#dae7ef');c.setLineDash([])
   for(const [i,pt] of ends.entries()){
    if(!l&&!r)continue;const [u,v]=xy(...pt)
    c.fillStyle='#15202d';c.fillRect(u-11,v-7,24,14);c.fillStyle='#f6f8ff';c.fillText((i?r:l)||'',u-8,v+4)
   }
  }
 }
 const size=[.05,.1,.2,.5,1,2,5,10,20,50,100].filter(n=>n*k<w*.21).at(-1)||.01
 c.fillStyle='#829bb0';c.fillRect(w-14-size*k,h-14,size*k,2);c.fillText(size+' NM',w-56,h-20)
 p.box.querySelector('.note').textContent=zoom>20?'FAA · OurAirports · © OpenStreetMap':'ZTL · HIGH BOUNDARY'
}
function draw(p){
 const {key,j,ctx:c,box,w,h,xy}=p
 c.drawImage(p.base,0,0);c.save();c.scale(devicePixelRatio,devicePixelRatio)
 const f=selected
 function route(){
  c.lineJoin="round";c.beginPath()
  for(const r of visiblePath(f,key))c.lineTo(...xy(r[1],r[2]))
  c.strokeStyle='#091420';c.lineWidth=5;c.stroke()
  c.strokeStyle=colors[j];c.lineWidth=2.6;c.stroke()
  if(!j&&showPoints){
   c.fillStyle='#d1f0ff';c.beginPath()
   const radius=zoom>8?2.25:1.15
   for(const r of f.real){
    const [u,v]=xy(r[1],r[2])
    if(u<0||v<0||u>w||v>h)continue
    c.moveTo(u+radius,v);c.arc(u,v,radius,0,Math.PI*2)
   }
   c.fill()
   c.fillStyle='#ffc277'
   for(const r of f.markers){const [u,v]=xy(r[1],r[2]);c.fillRect(u-2,v-2,4,4)}
  }
  if(j)for(const [,name,y,x] of f.route){
   const [u,v]=xy(y,x);c.fillStyle='#ffce77';c.fillRect(u-2,v-2,4,4)
   if(zoom>4){c.font='11px Mono';c.fillText(name,u+4,v-5)}
  }
 }
 p.hits=[]
 for(const flight of buckets[Math.floor(t/60)]){
  const r=displaySample(visiblePath(flight,key),t)
  if(!r)continue
  const [x,y]=xy(r[1],r[2])
  if(x<0||x>w||y<0||y>h)continue
  p.hits.push([x,y,flight,r])
 }
 if(f)p.hits.sort((a,b)=>(a[2]===f)-(b[2]===f))
 for(const [x,y,q,r] of p.hits){
  const active=q===f
  if(active)route()
  c.save();c.translate(x,y);c.rotate(r[5]*Math.PI/180)
  const scale=active?1.05:zoom<2?.62:zoom<10?.74:1
  if(active){
   c.beginPath();c.arc(0,0,16,0,2*Math.PI);c.fillStyle='#192b39';c.fill()
   c.strokeStyle='#ffcf77';c.lineWidth=1.4;c.stroke()
  }
  const img=sprite(active?'#ffe09c':r[3]==null?'#ffc277':colors[j]);c.globalAlpha=active?1:f ? .70 : .91
  if(q.stationary){
   c.fillStyle=active?'#ffe09c':'#ffc277';c.beginPath();c.arc(0,0,active?5:3,0,2*Math.PI);c.fill()
  }else c.drawImage(img,-12*scale,-12*scale,24*scale,24*scale)
  c.restore()
  if(active||zoom>40&&p.hits.length<30){
   c.font='11px Mono'
   const width=Math.ceil(c.measureText(q.call).width)+14
   const tx=active?Math.max(3,Math.min(w-width-3,x-width/2)):x+19+width>w?x-width-19:x+19
   const ty=active?(y+48>h?y-44:y+24):y<28?y+3:y-23
   if(active){
    c.beginPath();c.moveTo(x,ty>y?y+16:y-16);c.lineTo(x,ty>y?ty:ty+20)
    c.strokeStyle='#ffcf77';c.lineWidth=1;c.stroke()
   }
   c.fillStyle='#08121ef5';c.fillRect(tx,ty,width,20)
   c.fillStyle=active?'#ffcf7a':'#e7f2ff';c.fillText(q.call,tx+7,ty+14)
  }
 }
 if(f&&p.hits.at(-1)?.[2]!==f)route()
 c.restore()
 if(p.lastCount!==p.hits.length){
  p.lastCount=p.hits.length;box.querySelector('.live').textContent=p.lastCount+' in view'
 }
 if(p.metricFlight===f&&(!f||p.metricTick===Math.floor(t*5)))return
 p.metricFlight=f;p.metricTick=Math.floor(t*5)
 const a=stats[key],b=f?.[key+'Stats']
 const r=f&&(f.stationary&&!j?sample(f.real,t):displaySample(visiblePath(f,key),t))
 const values=f?[[r?r[3]==null?'GND':fmt(Math.round(r[3])):'—','Altitude ft'],[r?Math.round(r[4]):'—','Speed kt'],[r&&!f.stationary&&r[4]>=1?Math.round(r[5])%360+'°':'—','Track'],[b[3]??'—','Est. fuel kg']]:[[fmt(a.depart),'Takeoffs'],[fmt(a.landing),'Landings'],[a.airAlerts??'…','Air alerts'],[fmt(Math.round(a.kg/1000)),'Est. fuel t']]
 box.querySelector('.metrics').title=f?'Current telemetry and estimated fuel for the full baseline segment':'Current air alerts with baseline takeoffs, landings and fuel'
 box.querySelector('.metrics').innerHTML=values.map(([v,k])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('')
}
let filtered=[],limit=100,plans=[],decisionsOnly=false
$('airTotal').textContent=fmt(counts.aircraft)
const bank=trialBank(world,compiled.cases)
const bench=openBenchmark({world,bank,cadence,pause:()=>seek(t),jump:(event,key)=>{
 const [f,g]=event.ids.map(id=>flights[id])
 seek(event.t);select(f)
 const r=sample(f[key],event.t),q=sample(g[key],event.t)
 lat=(r[1]+q[1])/2;lon=(r[2]+q[2])/2;zoom=event.slant<500?70:16;dirty=true
 const route=$('detail').querySelector('.route')
 route.textContent=(key==='real'?'Recorded':'Simulated')+' · '+f.call+' / '+g.call+' · '+clock(event.t)+' UTC · '+event.horizontal.toFixed(3)+' NM · '+Math.round(event.verticalFt)+' ft vertical'
}})
const comparison=scoreboard(flights,log,compiled.report,(a,b)=>{
 stats.real.airAlerts=a.air;stats.sim.airAlerts=b.air
 for(const p of panels)p.metricFlight=undefined
 dirty=true
})
function overview(){
 const saved=log.filter(row=>row.audit?.model)
 plans=saved.filter(row=>row.audit.ok).map(row=>row.audit).sort((a,b)=>a.at-b.at)
 $('applied').textContent=fmt(plans.length)
 $('evaluated').textContent='of '+fmt(saved.length)+' evaluated'
 const markers=$('markers')
 markers.replaceChildren()
 for(const a of plans){
  const marker=document.createElement('i')
  marker.style.left=100*a.at/86400+'%'
  markers.append(marker)
 }
 for(const id of ['prevPlan','nextPlan'])$(id).disabled=!plans.length
 $('featured').hidden=!plans.some(a=>a.at===featuredTime&&a.gap)
 $('markKey').textContent=plans.length?'Luna interventions':'No Luna interventions'
}
function options(){
 const s=$('facility');s.replaceChildren(new Option('All facilities',''))
 for(const id of [...new Set(log.filter(r=>!$('kind').value||r[2]===$('kind').value).map(r=>r[3]))].sort())s.add(new Option(id,id))
 filter()
}
function filter(preserve=false){
 const query=$('aircraft').value.trim().toUpperCase()
 filtered=log.filter(row=>{
  const [,i,k,id]=row
  if(($('kind').value&&$('kind').value!==k)||($('facility').value&&$('facility').value!==id))return false
  if(!query||flights[i].search.includes(query))return true
  return row.caseId!=null&&compiled.cases[row.caseId].ids.some(id=>flights[id].search.includes(query))
 })
 if(preserve!==true){limit=100;$('feed').scrollTop=0}
 feed()
}
function mode(decisions){
 decisionsOnly=decisions
 $('decisions').setAttribute('aria-pressed',String(decisions))
 $('instructions').setAttribute('aria-pressed',String(!decisions))
 $('all').hidden=decisions;$('verdict').hidden=!decisions
 filter()
}
$('instructions').onclick=()=>mode(false)
$('decisions').onclick=()=>mode(true)
$('verdict').onchange=()=>filter()
$('openDecisions').onclick=()=>{
 $('aircraft').value=$('kind').value='';$('verdict').value='applied'
 options();mode(true)
}
function jumpPlan(a){
 if(!a)return
 seek(a.at)
 select(flights[a.id],true)
}
$('nextPlan').onclick=()=>jumpPlan(plans.find(a=>a.at>t+.1)||plans[0])
$('prevPlan').onclick=()=>jumpPlan(plans.findLast(a=>a.at<t-.1)||plans.at(-1))
function actionSummary(a){
 const pair=compiled.cases[a.key].ids
 return a.actions.map(x=>{
  const name=flights[pair[x.aircraft]].call
  const parts=[x.altitudeFt&&(x.altitudeFt>0?'+':'−')+fmt(Math.abs(x.altitudeFt))+' ft',
   x.speedKt&&(x.speedKt>0?'+':'−')+Math.abs(x.speedKt)+' kt',
   x.turnDeg&&Math.abs(x.turnDeg)+'° '+(x.turnDeg>0?'right':'left'),
   x.delaySec&&(x.delaySec>0?'Delay ':'Advance ')+Math.abs(x.delaySec)+' s',x.via?.join(' → ')].filter(Boolean)
  return '<div class="actionLine"><b>'+clean(name)+'</b><span>'+clean(parts.join(' · ')||x.effect.slice(0,44))+'</span></div>'
 }).join('')
}
let lastFeed
function feed(){
 const result=$('verdict').value
 const rows=decisionsOnly?filtered.filter(r=>r.audit?.model&&(result==='all'||r.audit.ok===(result==='applied'))):filtered
 let end=rows.length
 if(!full&&!decisionsOnly){
  let left=0
  while(left<end){const mid=(left+end)>>1;if(rows[mid][0]<=t)left=mid+1;else end=mid}
  lastFeed=end
 }
 $('n').textContent=fmt(end)+(decisionsOnly?' plans · full day':full?' messages · full day':' messages so far')
 const frag=document.createDocumentFragment()
 const recent=rows.slice(Math.max(0,end-limit),end).reverse()
 // Keep the selected maneuver in sight while newer messages arrive.
 if(selected&&!full&&!decisionsOnly){
  const pinned=plans.findLast(a=>flights[a.id]===selected&&a.at<=t&&t-a.at<300)
  const pinnedRow=pinned&&rows.find(row=>row.audit===pinned)
  if(pinnedRow){
   const index=recent.indexOf(pinnedRow)
   if(index>=0)recent.splice(index,1)
   recent.unshift(pinnedRow)
  }
 }
 for(const row of recent){
  const [at,i,k,id,msg]=row,f=flights[i],a=row.audit,el=document.createElement('button')
  if(f===selected)el.className='chosen'
  const applied=a?.model&&a.ok
  const tag='<small class="facility">'+clean(id)+' · '+clean(k)+'</small>'
  if(applied){
   el.classList.add('approved')
   el.innerHTML='<div class="feedhead">'+icon('shield-check')+'Luna · Applied<time>'+clock(a.at)+'</time></div>'+tag+
    (a.actions?actionSummary(a):clean(a.label))+
    (a.gap&&a.gap[1]!=null&&a.gap[0]!==a.gap[1]?'<div class="gap">Simulated gap <b>'+fmt(a.gap[0])+' → '+fmt(a.gap[1])+' ft</b></div>':'')
   el.title='Open the verified maneuver. The gap compares simulated vertical spacing before and after Luna at encounter onset.'
  }else{
   el.innerHTML='<div class="feedhead"><b>'+clean(f.call)+'</b>'+tag+'<time>'+clock(at)+'</time></div>'+
    '<div class="message">'+clean(a?.model&&!a.ok?'Rejected · '+a.why:msg)+'</div>'
   if(row.source&&!a){
    const origin=document.createElement('small')
    origin.className='source';origin.textContent=row.source==='LLM'?'Luna maneuver':row.source
    el.append(origin)
   }
   if(a?.model&&!a.ok&&decisionsOnly){
    const prop=document.createElement('div')
    prop.className='reason';prop.textContent=a.suggestion;el.append(prop)
   }
  }
  el.onclick=()=>{if(a?.model)jumpPlan(a);else{seek(at);select(f,true)}}
  frag.append(el)
 }
 if(end>limit){
  const more=document.createElement('button');more.textContent='Show earlier '+(decisionsOnly?'plans':'instructions');more.onclick=()=>{limit+=100;feed()};frag.append(more)
 }
 if(!end){
  const empty=document.createElement('p')
  empty.className='empty';empty.textContent=decisionsOnly?'No saved plans match these filters.':'No messages match this time and selection.'
  frag.append(empty)
 }
 $('feed').replaceChildren(frag)
}
function select(f,center=false){
 selected=f;dirty=true;$('results').hidden=true
 if(!f){$('detail').innerHTML=icon('crosshair')+'Select an aircraft to compare tracks<span class="space"></span><span class="legendGround">Ground</span><span class="baseline">Full-day totals</span>';feed();return}
 if(center){
  const r=sample(f.sim,t)||sample(f.real,t)||f.real[0]
  lat=r[1];lon=r[2];zoom=r[3]==null?110:2
 }
 const info=([id,why])=>'<span title="'+clean(why)+'">'+clean(id)+'</span>'
 $('detail').innerHTML='<div class="space"><b>'+clean(f.call)+' · '+clean(f.type)+' · '+f.hex.toUpperCase()+'</b> &nbsp; '+info(f.origin)+' → '+info(f.dest)+'<div class="route">'+(f.stationary?'Stationary · Insufficient movement to infer a flight path':'Inferred · '+(f.route.map(r=>clean((r[4]?r[4]+' / ':'')+r[1])).join(' › ')||'Track guides only'))+'</div></div><button id="points" aria-pressed="'+showPoints+'" title="Toggle recorded positions. Amber squares mark same-time or missing-altitude reports.">'+fmt(f.real.length+f.markers.length)+' points</button><button id="only">Filter ATC</button><button id="compare">Flight metrics</button><button id="deselect" aria-label="Clear selection">×</button>'
 $('points').onclick=()=>{showPoints=!showPoints;$('points').setAttribute('aria-pressed',String(showPoints));dirty=true}
 $('only').onclick=()=>{$('aircraft').value=f.call;filter()}
 $('compare').onclick=()=>report(f);$('deselect').onclick=()=>select(null);feed()
}
function seek(at){playing=false;$('pace').textContent='';$('play').innerHTML=icon('play');t=Math.max(0,Math.min(86399,at));dirty=true;feed()}
function airport(jump){
 const a=airports[$('airport').value]
 if(!a){$('airport').value='KATL';return airport(jump)}
 const e=a.events?.find(e=>e[0]>t+1)||a.events?.[0]
 if(jump&&e){seek(e[0]);select(e[1])}else select(null)
 ;[lat,lon]=a.p;zoom=113;dirty=true
 if(!e)$('detail').textContent='No connected surface movement in this airport’s replay. '+(!a.extra&&!a.run.length?'No runway geometry available. ':'')+(!a.lines&&!a.surface?'No mapped taxiways.':'')
 if(e&&!jump)$('detail').textContent=fmt(a.events.length)+' surface movements. Use Next movement to jump to the next track. '+(!a.lines&&!a.surface?'No mapped taxiways.':'')
}
function home(){lat=34.3;lon=-84.05;zoom=1;$('airport').value='';select(null)}
$('home').onclick=home;$('airport').onchange=()=>airport(false);$('jump').onclick=()=>airport(true)
$('kind').onchange=options;$('facility').onchange=filter;$('aircraft').oninput=filter
$('all').onclick=()=>{full=!full;$('all').textContent=full?'Up to now':'Full day';filter()}
$('clear').onclick=()=>{$('aircraft').value='';$('kind').value='';options()}
$('search').oninput=()=>{
 const q=$('search').value.trim().toUpperCase(),box=$('results')
 box.replaceChildren();box.hidden=!q
 if(!q)return
 for(const f of flights.filter(f=>f.search.includes(q)).sort((a,b)=>a.times[0]-b.times[0]).slice(0,40)){
  const el=document.createElement('button');el.textContent=f.call+' · '+f.hex+' · '+clock(f.times[0])
  el.onclick=()=>{seek(f.times[0]);select(f,true);$('search').value=''};box.append(el)
 }
 if(!box.children.length)box.textContent='No matching flights'
}
document.addEventListener('click',e=>{if(!$('find').contains(e.target))$('results').hidden=true})
function play(){then=performance.now();playing=true;$('play').innerHTML=icon('pause')}
$('play').onclick=()=>playing?seek(t):controllers.start()
$('time').oninput=()=>seek(+$('time').value)
$('ticks').innerHTML=Array.from({length:9},(_,i)=>'<span>'+String(i*3).padStart(2,'0')+'h</span>').join('')
function present(value){
 document.body.classList.toggle('presenting',value)
 $('present').innerHTML=icon(value?'x':'maximize')+(value?'Exit presentation':'Present')
 $('present').setAttribute('aria-pressed',String(value))
 dirty=true
}
$('present').onclick=()=>present(!document.body.classList.contains('presenting'))
document.addEventListener('keydown',e=>{
 if(document.querySelector('dialog[open]'))return
 if(e.key==='Escape')present(false)
 if(e.code==='Space'&&!e.repeat&&!e.target.closest('select,button,input,a,summary')){
  e.preventDefault();$('play').click()
 }
})
function report(f){
 $('metricsTitle').textContent=f?f.call+' · Flight metrics':'Full-day metrics'
 const rows=f?['Distance (NM)','Elapsed (s)','Surface (s)','Estimated airborne fuel (kg)'].map((s,i)=>[s,f.realStats[i],f.simStats[i]]):Object.entries({miles:'Distance (NM)',hours:'Time in region (h)',surface:'Surface time (min)',depart:'Takeoffs',landing:'Landings',kg:'Estimated airborne fuel (kg)',modeled:'Segments with fuel model'}).map(([k,s])=>[s,stats.real[k],stats.sim[k]])
 const comparisons=f?[f]:flights
 const errors=comparisons.filter(q=>q.error!=null).map(q=>q.error)
 const avg=arr=>arr.reduce((a,b)=>a+b,0)/arr.length
 const errorText=errors.length?'Mean horizontal difference '+avg(errors).toFixed(2)+' NM across overlapping airborne times (30 s samples, equal segment weights). ':''
 const landingText=f?(f.delta==null?'':'Simulated touchdown '+Math.round(Math.abs(f.delta))+' s '+(f.delta<0?'earlier.':'later.')):'Mean absolute touchdown difference '+Math.round(avg(landingErrors))+' s across '+fmt(landingErrors.length)+' paired landings.'
 $('report').innerHTML=(f?'':'<button id="compareDay">Compare conflicts with ADS-B →</button>')+'<p>Baseline totals use the original model inputs. Recorded playback and conflict screens use the restored archive reports. Simulated playback includes verified changes.</p>'+'<p>'+(f?clean(f.call)+' · '+clock(f.times[0])+' UTC':'Full UTC day · '+fmt(counts.aircraft)+' aircraft · '+fmt(counts.legs)+' estimated legs · '+fmt(flights.length)+' segments')+'</p><table><tr><th>Metric</th><th>Recorded</th><th>Simulated</th></tr>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+(v==null?'—':fmt(v))+'</td>').join('')+'</tr>').join('')+'</table><p>'+errorText+landingText+'</p><details><summary>Sources, methodology and limitations</summary><p>Observed ADS-B from adsb.lol, clipped to the FAA ZTL high-altitude footprint at all heights. A segment can end at a gap or a boundary. Both endpoints have evidence on '+fmt(counts.matched)+' segments. Proximity matches can be wrong. Fixes and airway labels are inferred from FAA NASR, not verified filings.</p><p>The simulation uses the same entry and observed speed and altitude profiles, smooth route guides, GFS winds and modeled taxi speeds on observed ground tracks. Fuel uses supported OpenAP types at 80% starting mass with grid limits. Neither side has measured fuel or schedule data.</p><p>The conflict comparison scans current trajectories separately. A proximity alert cannot establish an operational violation. Stationary reports with insufficient movement for flight are held in place.</p><p>'+counts.agents+' local rule-based agents · '+counts.holds+' departure holds · '+counts.changes+' segments with altitude changes. Four geographic ZTL sectors and terminal assignments are approximations. All messages are simulated. Research only.</p><p>'+counts.taxi+' of '+counts.airports+' airport records have taxiway mapping. '+groundFields.length+' airports have connected surface tracks in this replay. Geometry from FAA, OurAirports and © OpenStreetMap contributors (ODbL). Chart dates vary. See ZTL.md for coverage.</p></details>'
 if(!f)$('compareDay').onclick=()=>{$('metricsDialog').close();comparison.open()}
 $('metricsDialog').showModal()
}
$('info').onclick=()=>report();$('close').onclick=()=>$('metricsDialog').close()
let initialized=false,verified=0
const controllers=await setup({remember:bank.remember,play,world,compiled,rows:()=>filtered,now:()=>t,pause:()=>seek(t),go:a=>{seek(a.at);select(flights[a.id],true)},refresh:()=>{
 for(const f of flights.filter(f=>f.changed)){
  for(let i=Math.floor(f.times[0]/60);i<=Math.floor(f.times[3]/60);i++)if(!buckets[i].includes(f))buckets[i].push(f)
 }
 overview()
 const n=log.filter(row=>row.audit?.ok).length
 if(initialized&&n!==verified){comparison.update();bench.invalidate()}
 verified=n
 filter(true);dirty=true
}})
initialized=true;comparison.update()
overview();options()
function showFeatured(){
 const opening=plans.find(a=>a.at===featuredTime&&a.gap)
 $('search').value=$('kind').value=$('aircraft').value=''
 full=false;$('all').textContent='Full day';$('verdict').value='applied'
 home();options();mode(false)
 seek(opening&&controllers.readyUntil>=featuredTime?featuredTime:0)
 if(opening&&t===featuredTime)select(flights[opening.id])
}
$('featured').onclick=showFeatured
showFeatured()
$('loading').remove()
new ResizeObserver(()=>dirty=true).observe($('maps'))
let then=performance.now(),lastClock=-1,lastSidebar=0
document.addEventListener('visibilitychange',()=>{then=performance.now()})
function frame(now){
 const dt=Math.max(0,Math.min(.08,(now-then)/1000))
 then=now
 if(dirty||playing&&!document.hidden){
  if(playing&&!document.hidden){
   t=controllers.advance(t,dt,playback.speed)
   if(t>=86400)seek(0)
  }
  for(const p of panels){if(dirty)background(p);draw(p)}
  if(lastClock!==Math.floor(t)||dirty){
   lastClock=Math.floor(t);$('time').value=lastClock;$('time').style.setProperty('--pct',(100*t/86400)+'%');$('clock').textContent=clock(t)
  }
  if(now-lastSidebar>200&&!full&&!decisionsOnly&&filtered[lastFeed]?.[0]<=t){
   lastSidebar=now
   if($('feed').scrollTop<5)feed()
  }
  dirty=false
 }
 requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
}
start().catch(e=>{$('loading').textContent='Replay failed to load. '+e.message;console.error(e)})
