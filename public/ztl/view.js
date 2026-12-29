import {inspectStudy} from './center-view.js'
import {centerResults} from './center-results.js'
import {centerPolicy} from './center-policy.js'
import {assessmentButton,logEncounters} from './separation-view.js'
import {useAtlantaAirspace} from './geography.js'
import {archiveTracks,history as buildHistory,matches,radioStatus} from './flight-history.js'
import {historyButton,showFlightLog} from './flight-log-view.js'
import {coordinationView} from './coordination-view.js'
import {applyTerminal,terminalControls} from './terminal-view.js'
import {decisionRows,matchDecisions,describeDecision,decisionLabel} from './fleet-decisions.js'
import {reviewPanel,title} from './fleet-review-view.js'
import {metrics,applyFleet,fleetConflicts,fleetReport} from './fleet-view.js'
import {enrich} from './benchmark.js'
import {openBenchmark} from './benchmark-view.js'
import {legDisplay,position} from './legs.js'
import {clipArtccDisplay,enrouteRow,inArtcc,scanArtcc} from './artcc.js'
import {routeFilter,legCount} from './route-filter.js'
import {restoreStops,mapBearing} from './motion.js'
import {playbackControl} from './pace.js'
import {sample,displaySample,clock} from './sample.js'
import {workspace,trafficTable,$,fmt,clean,icon,put} from '../workspace.js'
import {inspector} from './inspector.js'
import {useMetar} from './weather.js'
const ui=workspace()
$('loadStatus').textContent='Loading routes and airport schedules…'
const keys=['real','sim'],colors=['#90c5e8','#83c9ac']
async function read(file){
 const res=await fetch('/ztl/'+file+'.json')
 if(!res.ok)throw Error(file)
 if(file!=='fleet'&&file!=='schedule'&&!file.startsWith('center-'))return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json()
 const bytes=await res.arrayBuffer()
 const hash=await crypto.subtle.digest('SHA-256',bytes)
 const plan=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
 plan.hash=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
 if(file.startsWith('center-')&&plan.hash!==centerResults.files[file])throw Error('Stale Center data')
 return plan
}
async function start(){
const [{flights,airports,ring,stats,counts,log},map,archive,fleet,evidence,initial,terminal,compiled,metar]=await Promise.all([
 read('region'),fetch('/data/map.json').then(r=>r.json()),
 fetch('/ztl/coverage.json').then(r=>r.json()),read('fleet'),read('leg-evidence'),
 fetch('/ztl/initial.json').then(r=>r.json()),read('schedule'),fetch('/ztl/hybrid.json').then(r=>r.json()),
 fetch('/ztl/metar.json').then(r=>r.ok?r.json():null)
])
const cadence=await fetch('/ztl/cadence.json').then(r=>r.json())
let next=0,done=0
async function load(){
 while(next*500<flights.length){
  const i=next++,[paths,extra]=await Promise.all([read('paths'+i),read('reports'+i)])
  const block=flights.slice(i*500,i*500+paths.length)
  paths.forEach(([real,sim],j)=>Object.assign(block[j],{real,legacy:real,sim}))
  enrich(block,extra,i*500).forEach(({real},j)=>block[j].observed=real)
  done+=paths.length;$('loadStatus').textContent='Loading paired tracks · '+Math.round(done/flights.length*100)+'%'
 }
}
await Promise.all(Array.from({length:4},load))
restoreStops({flights,log,stats,counts})
useAtlantaAirspace(airports)
useMetar(metar)
const archived=archiveTracks(flights,airports,log,compiled)
// Preserve the controller input and initial-state identity of saved decisions.
for(const f of flights){
 f.real=f.observed;delete f.observed
 f.markers=cadence.markers[f.id]||[]
}
applyFleet(flights,log,airports,ring,archive,fleet)
if(fleet){
 if(JSON.stringify(fleet.stats.initial)!==JSON.stringify(initial.initial))throw Error('Initial plan mismatch')
 fleet.initialHigh=initial.high
}
if(terminal){
 if(terminal.base!==fleet.hash)throw Error('Rebuild terminal schedule for this fleet')
 applyTerminal(flights,airports,log,fleet,terminal,metrics)
}
let showPoints=false
const playback=playbackControl('atlanta')
playback.bind($('speed'))
let t=45600,playing=false,selected=null,full=false,lat=34.3,lon=-84.05,zoom=1,dirty=true,source='sim',scheduled=false
function invalidate(){dirty=true;schedule()}
function schedule(){if(ui.page&&!scheduled){scheduled=true;requestAnimationFrame(frame)}}
const fields=Object.entries(airports)
for(const f of flights)f.search=(f.call+' '+f.hex).toUpperCase()
const planes=new Path2D('M0 -9 Q1.4 -9 1.5 -2 L7 2 V4 L1.3 2 L1 6 L3 8 V9 L0 8 L-3 9 V8 L-1 6 L-1.3 2 L-7 4 V2 L-1.5 -2 Q-1.4 -9 0 -9')
// Rasterize the fixed aircraft shape once. Rotate and translate at subpixel
// precision each frame without tessellating hundreds of paths on both maps.
const world={flights,airports,ring,log,fleet}
// A delayed exit must never add extra observations to the reference arm.
for(const f of flights)f.benchmarkEnd=Math.min(f.real.at(-1)[0],f.sim.at(-1)[0])
world.display=legDisplay(world,evidence)
clipArtccDisplay(world)
const legOf=f=>f?world.display.byId.get(f.id):null
let companion=null,encounterStatus=null,studyOverlay=null
const routes=routeFilter(world,archive,()=>{
 $('results').hidden=true
 $('search').value=''
 select(selected&&routes.includes(selected)?selected:null)
 roster()
})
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
// Precompute geographic coordinates once. Panning only changes the projection.
const geography=Object.fromEntries(['us','lakes','borders'].map(k=>[k,(k==='borders'?map[k]:map[k].flat()).map(poly=>poly.map(([x,y])=>[y,x]))]))
{
 $('mapNote').textContent='ZTL ARTCC · 16,000 ft handoff'
 $('sources').querySelector('[data-source=sim]').textContent='Plan'
}
const panels=keys.map((key,j)=>{
 const box=document.createElement('article')
 box.innerHTML='<div class="chart"><canvas tabindex="0" aria-label="'+(j?'Simulated':'Recorded')+' airspace. Arrow keys pan, plus and minus zoom."></canvas><div class="title">'+icon(j?'route':'satellite')+'<span class="mapSource">'+(j?('Combined plan'):'Recorded ADS-B')+'</span><span class="live"></span></div><div class="zoom"><button aria-label="Zoom in">'+icon('plus')+'</button><button aria-label="Zoom out">'+icon('minus')+'</button><button title="Fit Atlanta Center" aria-label="Fit ZTL">'+icon('locate-fixed')+'</button></div><div class="note"></div><div class="estimateTag"></div></div>'
 $('maps').append(box)
 const canvas=box.querySelector('canvas'),ctx=canvas.getContext('2d'),base=document.createElement('canvas')
 const panel={key,j,box,canvas,ctx,base,hits:[]}
 const buttons=box.querySelectorAll('button')
 buttons[0].onclick=()=>scale(1.8);buttons[1].onclick=()=>scale(1/1.8)
 buttons[2].onclick=home
 canvas.onkeydown=e=>{
  if(e.key==='+'||e.key==='=')scale(1.5)
  else if(e.key==='-')scale(1/1.5)
  else if(e.key.startsWith('Arrow')){
   lon+=((e.key==='ArrowRight')-(e.key==='ArrowLeft'))*50/panel.k/49.5
   lat+=((e.key==='ArrowUp')-(e.key==='ArrowDown'))*50/panel.k/60
   invalidate()
  }else return
  e.preventDefault()
 }
 canvas.onwheel=e=>{e.preventDefault();scale(Math.exp(-e.deltaY*.002),panel,e.offsetX,e.offsetY)}
 let drag
 canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY,lat,lon];canvas.setPointerCapture(e.pointerId)}
 canvas.onpointermove=e=>{
  if(!drag){
   if(!j&&selected&&showPoints){
    let best=7,hit
    for(const list of [...selected.side.real.spans.filter(s=>!s.estimate).map(s=>s.path),selected.markers])for(const r of list){
     const [x,y]=panel.xy(r[1],r[2]),d=Math.hypot(x-e.offsetX,y-e.offsetY)
     if(d<best){hit=r;best=d}
    }
    if(hit){
     canvas.title=selected.call+' · '+new Date(hit[0]*1000).toISOString().slice(11,23)+' UTC · '+hit[1]+', '+hit[2]+' · '+(typeof hit[3]==='string'?hit[3]:hit[3]==null?'Ground':hit[3]+' ft')
     return
    }
   }
   canvas.title=nearest(e)?.call||'';return
  }
  lat=drag[2]+(e.clientY-drag[1])/panel.k/60;lon=drag[3]-(e.clientX-drag[0])/panel.k/49.5;invalidate()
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
function setSource(value){
 source=value
 for(const p of panels)p.box.hidden=source!=='both'&&source!==p.key
 for(const b of $('sources').children)b.setAttribute('aria-pressed',String(b.dataset.source===source))
 $('viewCount').style.setProperty('--key',source==='sim'?'var(--green)':'var(--blue)')
 $('maps').classList.toggle('double',source==='both')
 invalidate()
}
for(const b of $('sources').children)b.onclick=()=>setSource(b.dataset.source)
setSource(source)
function scale(f,p,x,y){
 const z=Math.min(1800,Math.max(.75,zoom*f))
 if(p){lon+=(x-p.w/2)*(1-zoom/z)/p.k/49.5;lat-=(y-p.h/2)*(1-zoom/z)/p.k/60}
 zoom=z;invalidate()
}
function background(p){
 const w=p.canvas.clientWidth,h=p.canvas.clientHeight,d=Math.min(2,devicePixelRatio)
 p.w=w;p.h=h;p.k=Math.min(w/460,h/400)*zoom
 const k=p.k
 for(const c of [p.canvas,p.base]){c.width=w*d;c.height=h*d}
 const c=p.base.getContext('2d');c.scale(d,d)
 p.airportLabels=[]
 c.fillStyle='#10151b';c.fillRect(0,0,w,h)
 const xy=p.xy=(y,x)=>[w/2+(x-lon)*49.5*k,h/2-(y-lat)*60*k]
 function line(pts,color,width=1,fill=false){
  c.beginPath()
  for(const pt of pts)c.lineTo(...xy(...pt))
  if(fill){c.closePath();c.fillStyle=fill;c.fill()}
  if(color){c.strokeStyle=color;c.lineWidth=width;c.stroke()}
 }
 if(zoom<12){
  for(const poly of geography.us)line(poly,null,0,'#1b232c')
  for(const poly of geography.lakes)line(poly,null,0,'#091523')
  c.strokeStyle='#243140';c.lineWidth=.65;c.beginPath()
  for(let i=-100;i<-70;i++){const [x]=xy(0,i);c.moveTo(x,0);c.lineTo(x,h)}
  for(let i=20;i<50;i++){const [,y]=xy(i,0);c.moveTo(0,y);c.lineTo(w,y)}
  c.stroke()
  c.font='12px "IBM Plex Sans"';c.fillStyle='#697e94';c.textAlign='center'
  for(const [name,y,x] of [['Tennessee',35.8,-86.6],['Alabama',32.85,-86.96],['Georgia',32.74,-83.4],['South Carolina',34.5,-80.8],['North Carolina',35.83,-80.7],['Kentucky',37.1,-84.3]])c.fillText(name,...xy(y,x))
  c.textAlign='left'
 }
 for(const border of geography.borders)line(border,'#415268',1.15)
 c.setLineDash([7,4])
 line(ring,p.j?'#4f9e99':'#488fc6',1.5,p.j?'#13443d44':'#17467744')
 c.setLineDash([])
 c.font='11px "IBM Plex Mono"'
 if(zoom<5){
  const center=xy(...airports.KATL.p)
  c.strokeStyle='#59789570';c.lineWidth=.8
  for(const radius of [50,100,150]){
   c.beginPath();c.arc(...center,radius*k,0,2*Math.PI);c.stroke()
   c.fillStyle='#89a2b9';c.fillText(radius+' NM',center[0]+6,center[1]-radius*k-4)
  }
 }
 for(const [id,a] of fields){
  const [x,y]=xy(...a.p)
  if(x< -4*k||y< -4*k||x>w+4*k||y>h+4*k)continue
  if(k<28){
   if(k<4&&!['KATL','KCLT','KBHM','KCHA','KGSP','KHSV','KCAE','KTYS','KAVL','KCSG','KAHN','KMGM'].includes(id))continue
   if(k<10&&a.size==='small_airport')continue
   c.strokeStyle='#9aaec2';c.beginPath();c.arc(x,y,3,0,Math.PI*2);c.stroke();c.fillStyle='#b9cde1'
   if(['KATL','KCLT'].includes(id))p.airportLabels.push([id,x,y])
   else if(k>1.5||['KBHM','KCHA','KCAE','KTYS'].includes(id))c.fillText(id,x+5,y-4)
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
 p.box.querySelector('.note').textContent=zoom>20?'FAA · OurAirports · © OpenStreetMap':'FAA NASR · Natural Earth'
}
function draw(p){
 const {key,j,ctx:c,box,w,h,xy}=p
 c.drawImage(p.base,0,0);c.save();c.scale(Math.min(2,devicePixelRatio),Math.min(2,devicePixelRatio))
 const f=selected
 function route(){
  for(const {path,estimate,outside} of f.side[key].spans){
   if(estimate&&!routes.estimates())continue
   c.lineJoin='round';c.lineCap='round'
   // Show the full segment, then highlight the portion already flown.
   const track=new Path2D(),flown=new Path2D()
   for(let i=0;i<path.length;i++){
    const r=path[i],prev=path[i-1]
    const steps=i?Math.min(12,Math.ceil((r[0]-prev[0])/2)):1
    for(let k=1;k<=steps;k++){
     const q=k===steps?r:displaySample(path,prev[0]+(r[0]-prev[0])*k/steps)
     const [x,y]=xy(q[1],q[2])
     track.lineTo(x,y)
     if(q[0]<=t)flown.lineTo(x,y)
    }
   }
   const here=displaySample(path,t)
   if(here)flown.lineTo(...xy(here[1],here[2]))
   const dash=outside?[2,3]:estimate?[5,4]:[]
   c.strokeStyle='#091420';c.lineWidth=4.5;c.setLineDash(dash);c.stroke(track)
   c.strokeStyle=estimate?'#ffe9bf':outside?'#8d7a52':'#b18c51';c.lineWidth=estimate?2.5:outside?1.6:1.8;c.stroke(track)
   c.strokeStyle=estimate?'#ffe9bf':outside?'#c4b48a':'#f1c782';c.lineWidth=outside?1.8:2.4;c.stroke(flown);c.setLineDash([])
   for(const r of [path[0],path.at(-1)]){
    const [x,y]=xy(r[1],r[2])
    c.fillStyle='#10151b';c.beginPath();c.arc(x,y,outside?2.6:3.5,0,2*Math.PI);c.fill();c.lineWidth=1.6;c.stroke()
   }
  }
  if(!j&&showPoints){
   c.fillStyle='#ffe4ad';c.beginPath()
   const radius=zoom>8?2.25:1.15
   for(const span of f.side.real.spans)if(!span.estimate)for(const r of span.path){
    const [u,v]=xy(r[1],r[2])
    if(u<0||v<0||u>w||v>h)continue
    c.moveTo(u+radius,v);c.arc(u,v,radius,0,Math.PI*2)
   }
   c.fill()
   c.fillStyle='#dbb16a'
   for(const r of f.markers){const [u,v]=xy(r[1],r[2]);c.fillRect(u-2,v-2,4,4)}
  }
  const labels=[]
  if(j)for(const [,name,y,x] of f.route){
   const [u,v]=xy(y,x);c.fillStyle='#ffce77';c.fillRect(u-2,v-2,4,4)
   if(zoom>4&&u>=0&&u<w-46&&v>16&&v<h&&!labels.some(([x,y])=>Math.abs(x-u)<45&&Math.abs(y-v)<15)){
    labels.push([u,v]);c.font='11px "IBM Plex Mono"'
    c.strokeStyle='#111a21';c.lineWidth=3;c.strokeText(name,u+4,v-5);c.fillText(name,u+4,v-5)
   }
  }
 }
 p.hits=[]
 const seen=new Set()
 const shown=[...world.display.buckets[Math.floor(t/60)]]
 if(f&&!shown.includes(f))shown.push(f)
 if(companion&&!shown.includes(companion))shown.push(companion)
 for(const flight of shown){
  if(seen.has(flight))continue
  seen.add(flight)
  if(!routes.includes(flight)&&flight!==f&&flight!==companion)continue
  const inspect=flight===f||flight===companion
  const point=position(flight,key,t,routes.estimates(),inspect)
  if(!point)continue
  const {r,rows,estimate,outside}=point
  const [x,y]=xy(r[1],r[2])
  if(x<0||x>w||y<0||y>h)continue
  p.hits.push([x,y,flight,r,rows,estimate,outside])
 }
 if(f){
  p.hits.sort((a,b)=>(a[2]===f)-(b[2]===f))
  if(studyOverlay&&j)studyOverlay(c,xy,t)
  else route()
 }
 // Keep major airport labels legible without obscuring selectable targets.
 for(const [id,x,y] of p.airportLabels){
  const offsets=[[16,-32],[-50,-32],[19,22],[-53,22],[32,-5],[-66,-5]]
  const place=offsets.find(([dx,dy])=>!p.hits.some(([u,v])=>Math.abs(u-x-dx-17)<21&&Math.abs(v-y-dy-8)<12))
  if(!place)continue
  const [dx,dy]=place
  c.beginPath();c.moveTo(x,y);c.lineTo(x+dx+17,y+dy+8);c.strokeStyle='#889aad';c.stroke()
  c.fillStyle='#101820';c.fillRect(x+dx,y+dy,34,16)
  c.fillStyle='#c8d7e4';c.font='11px "IBM Plex Mono"';c.fillText(id,x+dx+4,y+dy+12)
 }
 // Reserve the selected data block first. Place other callsigns only in
 // vacant space so dense airport traffic remains selectable.
 const blocks=[]
 function placeLabel([x,y,q,r,,estimate]){
  const active=q===f
  if(!active&&q!==companion&&(zoom<=40||p.hits.length>=30))return
  c.font='11px "IBM Plex Mono"'
  const telemetry=(r[3]==null?'GND':fmt(r[3])+' ft')+'  '+fmt(r[4])+' kt'
  const width=Math.ceil(Math.max(c.measureText(active?telemetry:'').width,c.measureText(q.call+(estimate?' · EST':'')).width))+14
  const height=active?36:20
  const left=Math.max(3,Math.min(w-width-3,x-width/2))
  const below=[left,y+24],above=[left,y-height-24]
  const options=active?[below,above]:[[x+19,y-23],[x-width-19,y-23],[x+19,y+3],[x-width-19,y+3]]
  const fit=options.find(([u,v])=>u>=0&&v>=0&&u+width<w&&v+height<h&&
    !blocks.some(b=>u<b.tx+b.width+4&&u+width+4>b.tx&&v<b.ty+b.height+4&&v+height+4>b.ty)&&
    !p.hits.some(([a,b])=>a>u-11&&a<u+width+11&&b>v-11&&b<v+height+11))
  if(!fit&&!active)return
  const [tx,ty]=fit||(y+64>h?above:below)
  blocks.push({x,y,q,estimate,active,telemetry,tx,ty,width,height})
 }
 if(f||zoom>40)for(let i=p.hits.length-1;i>=0;i--)placeLabel(p.hits[i])
 for(const [x,y,q,r,path,estimate] of p.hits){
  const active=q===f
  if(estimate){
   c.save();c.beginPath();c.arc(x,y,active?20:10,0,2*Math.PI);c.setLineDash([3,3]);c.strokeStyle='#ffe9bf';c.stroke();c.restore()
  }
  const bearing=mapBearing(path,r,displaySample)
  c.save();c.translate(x,y);c.rotate(bearing*Math.PI/180)
  const scale=active?1.1:zoom<2?(source==="both"?.62:.77):zoom<10?.85:1
  if(active||q===companion){
   c.beginPath();c.arc(0,0,16,0,2*Math.PI);c.fillStyle='#192b39';c.fill()
   c.strokeStyle=encounterStatus?.includes('VIOLATION')?'#e57373':encounterStatus?'#82b5d8':'#dbb16a';c.lineWidth=1.4;c.stroke()
  }
  const img=sprite(active?'#f0cd8e':r[3]==null?'#bdabc9':j&&q.fleet?.reason?'#9ca8b5':colors[j])
  const fade=Math.min(1,(t-path[0][0])/5,(path.at(-1)[0]-t)/5)
  c.globalAlpha=active||q===companion?1:(f ? .62 : .94)*(.38+.62*fade)
  if(q.stationary){
   c.fillStyle=active?'#f0cd8e':'#bdabc9';c.beginPath();c.arc(0,0,active?5:3,0,2*Math.PI);c.fill()
  }else c.drawImage(img,-12*scale,-12*scale,24*scale,24*scale)
  c.restore()
 }
 for(const {x,y,q,estimate,active,telemetry,tx,ty,width,height} of blocks){
  if(active){
   c.beginPath();c.moveTo(x,ty>y?y+16:y-16);c.lineTo(x,ty>y?ty:ty+height)
   c.strokeStyle='#dbb16a';c.lineWidth=1;c.stroke()
  }
  c.fillStyle=active?'#dbb16a':'#08121ef5';c.fillRect(tx,ty,width,height)
  c.fillStyle=active?'#161e29':'#e7f2ff';c.fillText(q.call+(estimate?' · EST':''),tx+7,ty+14)
  if(active)c.fillText(telemetry,tx+7,ty+29)
 }
 c.restore()
 const selectedHit=p.hits.find(h=>h[2]===f)
 const estimated=selectedHit?.[5]
 put(box.querySelector('.estimateTag'),studyOverlay&&j?'Solid · final pair paths':estimated?'Estimated position · '+estimated:selectedHit?.[6]?'Dotted · outside ZTL ARTCC':routes.estimates()?'Dashed · estimate · Dotted · outside ARTCC':'Estimates off')
 if(p.lastCount!==p.hits.length){
  p.lastCount=p.hits.length;box.querySelector('.live').textContent=p.lastCount?p.lastCount+' in view':'None in view'
 }
}
let filtered=[],limit=100,plans=[],decisionsOnly=false,reviewRows=[]
let coordinationOnly=false,segment=null,currentHistory,archivedHistory
function history(){
 return $('replaySource').value==='archive'?(archivedHistory??=buildHistory(archived)):(currentHistory??=buildHistory(world))
}
function segmentAt(f){
 const source=history().flights
 return f.parts.find(part=>{
  const path=source[part.id].sim
  return path[0][0]<=t&&t<=path.at(-1)[0]
 })?.id??f.id
}
function jumpMessage(id,at){
 seek(at);select(flights[id],true)
}
$('closeLog').onclick=()=>$('flightLog').close()
$('airTotal').textContent=fmt(counts.aircraft)
const bank={trials:[]}
function inspectPair(event,key){
 const [f,g]=event.ids.map(id=>flights[id])
 seek(event.t);select(f);companion=legOf(g);setSource(key==='legacy'?'real':key)
 ui.go('airspace')
 if(event.study){
  studyOverlay=inspectStudy(world,event,points=>{
   seek(event.t);setSource('sim')
   const ys=points.map(r=>r[1]),xs=points.map(r=>r[2])
   lat=(Math.min(...ys)+Math.max(...ys))/2;lon=(Math.min(...xs)+Math.max(...xs))/2
   zoom=280/Math.max(12,60*(Math.max(...ys)-Math.min(...ys)),49.5*(Math.max(...xs)-Math.min(...xs)))
   invalidate()
  })
  return
 }
 const r=sample(f[key],event.t),q=sample(g[key],event.t)
 if(!r||!q)return
 lat=(r[1]+q[1])/2;lon=(r[2]+q[2])/2;zoom=event.type==='surface'?113:event.slant<500?70:16;invalidate()
 $('encounter').hidden=false
 $('encounter').textContent=f.call+' / '+g.call+' · '+clock(event.t)+' UTC'+(event.horizontal!=null?' · '+event.horizontal.toFixed(3)+' NM · '+Math.round(event.verticalFt)+' ft vertical':' · '+(event.type==='air'?'Airborne':'Surface')+' alert')
 if(event.forecast)$('encounter').textContent=f.call+' / '+g.call+' · '+clock(event.t)+' UTC · '+event.forecast
 if(event.assessment){
  encounterStatus=event.assessment.classification
  $('encounter').append(' ',assessmentButton(event,key,world))
 }
}
const bench=openBenchmark({world,bank,cadence,jump:inspectPair})
const comparison=fleetConflicts(world,ui,inspectPair,refreshReplay)
const readPosition=(f,key)=>position(f,key,t,routes.estimates())?.r
const inspectPosition=(f,key)=>position(f,key,t,routes.estimates(),true)
const detail=inspector({showOperation,now:()=>t,read:(f,key)=>inspectPosition(f,key)?.r,estimate:(f,key)=>inspectPosition(f,key)?.estimate,estimates:routes.estimates,history,flights,
 openLog:f=>{seek(t);showFlightLog(history(),segmentAt(f),$('replaySource').selectedOptions[0].text,jumpMessage);logEncounters(world,segmentAt(f),inspectPair)},
 showMap:f=>{if(!inspectPosition(f,'real')&&!inspectPosition(f,'sim'))seek(source!=='real'?f.times[2]:f.times[0]);select(f,true);ui.go('airspace')},
 report,clear:()=>select(null),filter:f=>{
  segment=segmentAt(f)
  $('aircraft').value=flights[segment].call
  $('kind').value=$('facility').value=''
  mode(false);ui.go('atc')
 },
 points:()=>showPoints,toggle:()=>{showPoints=!showPoints;if(source==='sim')setSource('real');invalidate();return showPoints}})
const roster=trafficTable({legCount,getFlights:routes.list,candidates:()=>new Set(world.display.buckets[Math.floor(t/60)]),selected:()=>selected,choose:f=>select(f,true),getState:f=>{
 const p=readPosition(f,'sim')
 return p?[p[3]==null?'Ground':'Airborne',(position(f,'sim',t,routes.estimates())?.estimate?'Est. ':'')+fmt(p[3]),fmt(p[4]),p[4]<1?'—':Math.round(p[5])%360+'°']:['Outside time','—','—','—']
}})
$('runDetails').onclick=()=>$('agentButton').click()
$('restart').onclick=()=>{seek(0);home();ui.go('airspace')}
$('resumeMap').onclick=()=>ui.go('airspace')
function timeline(){
 const markers=$('markers')
 markers.replaceChildren()
 for(const a of plans){
  const marker=document.createElement('button')
  marker.style.left=100*a.at/86400+'%'
  if(fleet){
   // Previous/next provide keyboard access without extra tab stops.
   marker.tabIndex=-1
   marker.title='Original closest approach · '+clock(a.at)+' UTC · '+describeDecision(a,flights,world.review.provider)
   marker.setAttribute('aria-label',marker.title)
   marker.onclick=()=>jumpPlan(a)
  }
  markers.append(marker)
 }
 for(const id of ['prevPlan','nextPlan'])$(id).disabled=!plans.length
}
function overview(){
 if(fleet){
  const provider=world.review?.provider==='mock'?'Mock':'Luna'
  reviewRows=decisionRows(world.review)
  plans=reviewRows.filter(row=>row.result==='applied')
  $('decisions').textContent=provider+' decisions'
  for(const id of ['prevPlan','nextPlan','markKey'])$(id).hidden=!plans.length
  for(const id of ['prevPlan','nextPlan']){
   $(id).title=(id==='prevPlan'?'Previous':'Next')+' applied '+provider+' decision'
   $(id).setAttribute('aria-label',$(id).title)
  }
  $('markKey').textContent=provider+' · '+fmt(plans.length)+' applied'
  $('markKey').title='All applied changes at original closest approach (UTC)'
  timeline()
  return
 }
}
function options(){
 const bundle=history(),list=coordinationOnly?bundle.coordination:bundle.rows
 const kind=$('kind'),facility=$('facility'),k=kind.value,id=facility.value
 const types=new Set(),sites=new Set()
 for(const row of list){
  types.add(row[2])
  if(!k||row[2]===k)sites.add(row[3])
  if(row.other){
   types.add(row.other[0])
   if(!k||row.other[0]===k)sites.add(row.other[1])
  }
 }
 kind.replaceChildren(new Option('All types',''),...[...types].sort().map(v=>new Option(v,v)))
 if(types.has(k))kind.value=k
 else if(k)return options()
 facility.replaceChildren(new Option('All facilities',''),...[...sites].sort().map(v=>new Option(v,v)))
 if(sites.has(id))facility.value=id
 filter()
}
function filter(){
 const query=$('aircraft').value.trim().toUpperCase()
 if(decisionsOnly){
  filtered=matchDecisions(reviewRows,flights,$('verdict').value,query)
   .filter(r=>r.decision.ids.every(id=>inArtcc(flights[id],r.at,'sim')))
  if(segment!=null)filtered=filtered.filter(r=>r.decision.ids.includes(segment))
 }
 else{
  const bundle=history(),criteria={segment,query,kind:$('kind').value,facility:$('facility').value}
  const rows=coordinationOnly?bundle.coordination:segment==null?bundle.rows:bundle.byFlight.get(segment)||[]
  const key=$('replaySource').value==='archive'?'real':'sim'
  filtered=rows.filter(row=>matches(row,flights,criteria)&&enrouteRow(row,flights,key))
 }
 limit=100;$('feed').scrollTop=0
 feed()
}
function mode(decisions,coord=false){
 coordinationOnly=coord
 $('coordination').setAttribute('aria-pressed',String(coord))
 $('radioPanel').hidden=decisions
 decisionsOnly=decisions
 $('decisions').setAttribute('aria-pressed',String(decisions))
 $('instructions').setAttribute('aria-pressed',String(!decisions&&!coord))
 $('kind').hidden=$('facility').hidden=decisions
 $('all').hidden=decisions;$('verdict').hidden=!decisions
 if(fleet){
  $('decisionTimeNote').hidden=!decisions
  const labels=decisions?['UTC','Aircraft','Paired with','Decision / reason']:['UTC','Callsign','Facility','Instruction / disposition']
  document.querySelectorAll('#atc .logHeader span').forEach((el,i)=>el.textContent=labels[i])
  $('aircraft').placeholder=decisions?'Filter either aircraft…':'Filter by aircraft…'
 }
 options()
}
$('replaySource').onchange=()=>{
 $('kind').value=$('facility').value=''
 options();detail.show(selected)
}
$('coordination').onclick=()=>mode(false,true)
$('instructions').onclick=()=>mode(false)
$('decisions').onclick=()=>mode(true)
$('verdict').onchange=()=>filter()
$('openDecisions').onclick=()=>{
 $('aircraft').value=$('kind').value='';$('verdict').value='applied'
 segment=null;mode(true);ui.go('atc')
}
function jumpPlan(a){
 if(!a)return
 {
  const f=flights[a.id],g=flights[a.other]
  // A release shift can move a flight entirely off the original encounter time.
  const r=sample(f.sim,a.at),q=sample(g.sim,a.at)
  ui.go('airspace')
  seek(a.at);select(f);companion=legOf(g);setSource('sim')
  const center=r||q||sample(f.fleet.path||f.real,a.at)||sample(g.fleet.path||g.real,a.at)
  if(r&&q){
   lat=(r[1]+q[1])/2;lon=(r[2]+q[2])/2
   zoom=Math.min(20,250/Math.max(Math.abs(r[1]-q[1])*60,Math.abs(r[2]-q[2])*49.5))
  }else if(center){
   lat=center[1];lon=center[2];zoom=12
  }
  $('encounter').hidden=false
  const absent=[!r&&f.call,!q&&g.call].filter(Boolean)
  $('encounter').textContent=describeDecision(a,flights,world.review.provider)+' · Original closest approach '+clock(a.at)+' UTC'+
   (absent.length?' · Outside revised flight window at this time — '+absent.join(' / '):'')
 }
}
$('nextPlan').onclick=()=>jumpPlan(plans.find(a=>a.at>t+.1)||plans[0])
$('prevPlan').onclick=()=>jumpPlan(plans.findLast(a=>a.at<t-.1)||plans.at(-1))
let lastFeed
function status(){
 if(ui.page!=='atc'||decisionsOnly)return
 const f=selected&&history().flights[segmentAt(selected)]
 put($('radioStatus'),radioStatus(f,t,airports)+($('replaySource').value==='archive'?' · Map shows current plan':''))
}
function feed(){
 if(ui.page!=='atc')return
 status()
 const result=$('verdict').value
 const rows=filtered
 let end=rows.length
 if(!full&&!decisionsOnly){
  let left=0
  while(left<end){const mid=(left+end)>>1;if(rows[mid][0]<=t)left=mid+1;else end=mid}
  lastFeed=end
 }
 const review=decisionsOnly
 if(review)document.querySelector('#atc .logHeader span:nth-child(2)').textContent=result==='applied'?'Changed':'Aircraft'
 $('n').textContent=fmt(end)+(review?' decisions · full day':decisionsOnly?' plans · full day':full?' messages · full day':' messages so far')
 const frag=document.createDocumentFragment()
 const recent=rows.slice(Math.max(0,end-limit),end).reverse()
 for(const row of recent){
  if(review){
   const {at,id,other,decision,result}=row,el=document.createElement('button')
   const applied=result==='applied',label=decisionLabel(result)
   el.classList.toggle('approved',applied)
   el.classList.toggle('chosen',legOf(flights[id])===selected&&at===t)
   el.innerHTML='<time>'+clock(at)+'</time><b>'+clean(flights[id].call)+'</b><span class="pairCall">'+clean(flights[other].call)+'</span>'+
    '<div class="message"><strong>'+(applied?icon('shield-check'):'')+label+'</strong> · '+clean(decision.reason)+'</div>'
   el.title='Inspect at original closest approach · '+describeDecision(row,flights,world.review.provider)
   if(result==='archived'){
    el.title='Archived · Inspect the earlier proposal without changing the active flight'
    el.onclick=()=>{select(flights[id]);$('encounter').hidden=false;$('encounter').textContent='Archived · '+clock(at)+' UTC · '+describeDecision(row,flights,world.review.provider)}
   }else el.onclick=()=>jumpPlan(row)
   frag.append(el)
   continue
  }
  const f=flights[row[1]],el=historyButton(row,f)
  if(legOf(f)===selected){el.className='chosen';if(row[0]===t)el.setAttribute('aria-current','time')}
  el.onclick=()=>jumpMessage(segment??f.id,row[0])
  frag.append(el)
 }
 if(end>limit){
  const more=document.createElement('button');more.textContent='Show earlier '+(review?'decisions':decisionsOnly?'plans':'instructions');more.onclick=()=>{limit+=100;feed()};frag.append(more)
 }
 if(!end){
  const empty=document.createElement('p')
  empty.className='empty';empty.textContent=decisionsOnly?'No saved plans match these filters.':'No messages match this time and selection.'
  if(review)empty.textContent=world.review?'No decisions match. Change the outcome or reset the aircraft filter.':'Choose Load saved Luna run to see verified local decisions. No model call is needed.'
  if(!review||world.review||$('atcLoadStatus').hidden)frag.append(empty)
 }
 $('feed').replaceChildren(frag)
}
function select(f,center=false){
 f=legOf(f)
 companion=null;encounterStatus=null;studyOverlay=null
 selected=f;put($('focusCall'),f?'Selected  '+f.call:'');invalidate();$('results').hidden=true
 detail.show(f)
 if(!f){feed();return}
 if(center){
  const r=inspectPosition(f,'sim')?.r||inspectPosition(f,'real')?.r||f.real[0]
  lat=r[1];lon=r[2];zoom=r[3]==null?110:2
 }
 feed()
}
function setPlaying(value){
 playing=value
 $('play').innerHTML=icon(value?'pause':'play')
 $('play').setAttribute('aria-label',value?'Pause replay':'Play replay')
 put($('playState'),value?'Playing':'Paused')
 $('playState').classList.toggle('playing',value)
}
function seek(at){
 setPlaying(false);$('pace').textContent=''
 t=Math.max(0,Math.min(86399,at));invalidate();feed()
}
function airport(jump){
 const a=airports[$('airport').value]
 if(!a){if(!jump)return home();$('airport').value='KATL';return airport(jump)}
 const e=a.visibleEvents.find(e=>e[0]>t+1)||a.visibleEvents[0]
 if(jump&&e)return showOperation(e[1],e[0])
 select(null)
 ;[lat,lon]=a.p;zoom=113;invalidate()
 if(!e)$('detail').textContent='No surface movement with the current filters. '+(!a.extra&&!a.run.length?'No runway geometry available. ':'')+(!a.lines&&!a.surface?'No mapped taxiways.':'')
 if(e&&!jump)$('detail').textContent=fmt(a.visibleEvents.length)+' surface movements. Use Next movement to jump to the next track. '+(!a.lines&&!a.surface?'No mapped taxiways.':'')
}
function home(){lat=34.3;lon=-84.05;zoom=1;$('airport').value='';select(null)}
$('airport').onchange=()=>airport(false);$('jump').onclick=()=>airport(true)
$('kind').onchange=options;$('facility').onchange=filter;$('aircraft').oninput=()=>{segment=null;filter()}
$('all').onclick=()=>{full=!full;$('all').textContent=full?'Up to now':'Full day';filter()}
$('clear').onclick=()=>{segment=null;$('aircraft').value=$('kind').value=$('facility').value='';options()}
$('search').oninput=()=>{
 const q=$('search').value.trim().toUpperCase(),box=$('results')
 box.replaceChildren();box.hidden=!q
 if(!q)return
 for(const [id,a] of fields.filter(([id])=>id===q||id==='K'+q).slice(0,2)){
  const el=document.createElement('button')
  el.textContent=id+' · Airport · '+fmt(a.visibleEvents.length)+' movements'
  el.onclick=()=>{$('airport').value=id;airport(false);$('search').value='';box.hidden=true}
  box.append(el)
 }
 for(const f of routes.list().filter(f=>f.search.includes(q)).sort((a,b)=>a.times[0]-b.times[0]).slice(0,40)){
  const el=document.createElement('button');el.textContent=f.call+' · '+f.origin[0]+' → '+f.dest[0]+' · '+f.utc+' UTC · '+f.hex
  el.onclick=()=>{seek(source!=='real'?f.times[2]:f.times[0]);select(f,true);$('search').value=''};box.append(el)
 }
 if(!box.children.length)box.textContent='No matches in visible traffic. Check route filters.'
}
document.addEventListener('click',e=>{if(!$('find').contains(e.target))$('results').hidden=true})
function play(){then=performance.now();setPlaying(true);schedule()}
$('play').onclick=()=>playing?seek(t):play()
$('time').oninput=()=>seek(+$('time').value)
$('ticks').innerHTML=Array.from({length:9},(_,i)=>'<span>'+String(i*3).padStart(2,'0')+'h</span>').join('')
function present(value){
 document.body.classList.toggle('presenting',value)
 $('present').setAttribute('aria-label',value?'Exit presentation':'Present airspace')
 $('present').innerHTML=icon(value?'x':'maximize')+(value?'Exit presentation':'Present')
 $('present').setAttribute('aria-pressed',String(value))
 invalidate()
}
$('present').onclick=()=>present(!document.body.classList.contains('presenting'))
document.addEventListener('keydown',e=>{
 if(document.querySelector('dialog[open]'))return
 if(e.key==='Escape'){$('results').hidden=true;present(false)}
 if(e.key==='/'&&ui.page==='airspace'&&!e.target.matches('input,select')){e.preventDefault();$('search').focus()}
 if(e.key==='Enter'&&e.target===$('search')&&!$('results').hidden&&$('search').value.trim())$('results').querySelector('button')?.click()
 if(e.code==='Space'&&!e.repeat&&!e.target.closest('select,button,input,a,summary')){
  e.preventDefault();$('play').click()
 }
})
function report(f){return fleetReport(f,world)}
report();$('close').onclick=()=>$('metricsDialog').close()
let scanVersion=0
async function refreshArtccScan(){
 const version=++scanVersion
 if(world.review?.study&&!world.control){
  world.artccScan=null
  return
 }
 const policy=world.separationPolicy??centerPolicy(world)
 // Do not transfer simulated airspace authorizations to recorded tracks.
 const snapshot={...world,separationPolicy:policy,recordedPolicy:centerPolicy(world,undefined,policy.mode)}
 world.artccScan={status:'Scanning ZTL ARTCC windows…'}
 report()
 try{
  const stop=()=>version!==scanVersion
  const arms=world.review?['real','deterministic','luna']:['real','deterministic']
  const results=[]
  for(const arm of arms){
   const progress=async pct=>{
    if(stop())return
    const status=$('daily').querySelector('[data-artcc-status]')
    if(status)status.textContent='Scanning ZTL ARTCC windows · '+Math.floor(100*(results.length+pct)/arms.length)+'%'
    await new Promise(resolve=>setTimeout(resolve,0))
   }
   results.push(await scanArtcc(snapshot,arm,progress,stop))
   if(stop())return
  }
  const [real,deterministic,luna=null]=results
  world.artccScan={real,deterministic,luna}
 }catch(error){
  if(version!==scanVersion)return
  console.error(error)
  world.artccScan={status:'ARTCC scan unavailable'}
 }
 report()
}
comparison.update()
overview()
function showOperation(f,at){
 const r=sample(f.sim,at)
 if(!r)return
 ui.go('airspace');setSource('sim')
 seek(at);select(f)
 lat=r[1];lon=r[2]
 zoom=r[3]==null?155:r[3]>5000?11:85
 const event=f.terminal?.events.find(e=>Math.abs(e.at-at)<1)
 if(event)$('airport').value=event.id
 else if(f.terminal)$('airport').value=f.terminal.events.reduce((a,b)=>Math.abs(a.at-at)<Math.abs(b.at-at)?a:b).id
 else $('airport').value=''
 invalidate()
}
function showMovement(e,kind){
 const at=kind==='Hold'?e.f.terminal.hold.at:kind==='Taxi'?(e.edge+e.at+(e.dep?-1:1)*e.roll)/2:e.at
 $('airport').value=e.id
 showOperation(e.f,at)
}
const example=terminalControls(world,showMovement)
if(map.unavailable)$('mapNote').textContent='Base map unavailable'
ui.connected(true)
function refreshReplay(){
 currentHistory=undefined
 studyOverlay=null
 const planTitle=title(world.review)+(world.control?' · predictive':'')
 for(const f of flights)if(f.fleet.path&&!f.terminal)f.simStats=metrics(f.sim)
 if(world.control)for(const [f] of world.control.before)f.simStats=metrics(f.sim)
 world.display=legDisplay(world,evidence)
 clipArtccDisplay(world)
 selected=legOf(selected);companion=legOf(companion)
 routes.refresh()
 detail.show(selected)
 panels[1].box.querySelector('.mapSource').textContent=planTitle
 $('sessionSource').textContent='Atlanta Center · '+planTitle
 $('benchSide').options[1].text=planTitle
 overview()
 options()
 comparison.update();bench.invalidate();report();roster();invalidate()
 refreshArtccScan()
}
await reviewPanel(world,refreshReplay,()=>seek(t),()=>{$('verdict').value='applied';mode(true)},read,comparison.resetControl)
if(!currentHistory)options()
if(!world.artccScan&&!world.review?.study)refreshArtccScan()
function showFeatured(){
 if(!example)return
 setSource('sim')
 const window=example.f.artcc?.sim?.[0]
 seek(window?(window.enter+window.exit)/2:Math.max(example.f.times[2],example.at-27))
 select(example.f,true)
 $('airport').value=''
}
$('featured').onclick=()=>{showFeatured();ui.go('airspace')}
$('regionView').onclick=()=>{home();ui.go('airspace')}
showFeatured()
const updateCoordination=coordinationView(world,()=>t,seek,()=>selected)
let then=performance.now(),lastClock=-1,lastSidebar=0,lastTick=-1
ui.mount(page=>{
 present(false)
 if(page==='atc')feed()
 if(page==='conflicts')comparison.list()
 if(page==='analytics')bench.enter()
 invalidate()
})
new ResizeObserver(invalidate).observe($('maps'))
document.addEventListener('visibilitychange',()=>{then=performance.now();if(!document.hidden)invalidate()})
function frame(now){
 scheduled=false
 if(document.hidden)return
 const dt=Math.max(0,Math.min(.08,(now-then)/1000))
 then=now
 if(playing){
  t+=dt*playback.speed
  if(t>=86400)seek(0)
 }
 if(ui.page==='airspace'){
  const shown=panels.filter(p=>!p.box.hidden)
  for(const p of shown){if(dirty)background(p);draw(p)}
  const outside=(selected&&!routes.includes(selected))||(companion&&!routes.includes(companion))
  if(dirty)put($('scopeNote'),studyOverlay?'Inspecting full pair paths':outside?'Inspection includes filtered traffic':legCount(routes.list())+' · solid ARTCC · dotted outside')
  put($('viewCount'),source==='both'?'ADS-B / Plan':source==='real'?'ADS-B':'Plan')
 }
 if(lastTick!==Math.floor(t*4)||dirty){
  detail.tick();lastTick=Math.floor(t*4)
 }
 if(lastClock!==Math.floor(t)||dirty){
  status();updateCoordination();lastClock=Math.floor(t);$('time').value=lastClock;$('scrub').style.setProperty('--pct',(100*t/86400)+'%');put($('clock'),clock(t))
  $('time').setAttribute('aria-valuetext',clock(t)+' UTC')
  roster()
 }
 if(ui.page==='atc'&&now-lastSidebar>350&&!full&&!decisionsOnly&&filtered[lastFeed]?.[0]<=t){
  lastSidebar=now
  if($('feed').scrollTop<5&&!$('feed').contains(document.activeElement))feed()
 }
 dirty=false
 if(playing)schedule()
}
}
start().catch(e=>{
 $('loading').innerHTML='<div role="alert">Replay unavailable<small>Check the local server and track files.</small><button id="retry">Reload replay</button></div>'
 $('retry').onclick=()=>location.reload()
 console.error(e)
})
