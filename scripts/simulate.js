import {insideLimits,minima} from '../public/ztl/separation.js'
import {guardPlan} from '../public/ztl/guard.js'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {geography,authority} from '../public/ztl/authority.js'
// Legacy counterfactual generator. Causal mode runs through scripts/causal.js.
// Offline paired experiment. Never calls an external inference or aviation service.
import {stationaryPath} from '../public/ztl/motion.js'
import fs from 'node:fs'
import {gzipSync} from 'node:zlib'
import {distance,course,smoothPath,gfs,fuelRate,inside} from '../public/engine.js'
import {sample,pos} from '../public/ztl/sample.js'
const {airports,flights,frames,ring}=JSON.parse(fs.readFileSync(process.argv[2]))
useAtlantaAirspace(airports)
const models=JSON.parse(fs.readFileSync(new URL('../public/data/models.json',import.meta.url)))
const D=Math.PI/180,clamp=(v,a,b)=>Math.max(a,Math.min(v,b)),round=Math.round
const log=[],agents=new Map(),epoch=1794528000
const wind=(p,t)=>gfs(frames,pos(p),epoch+t)
const dist=(a,b)=>distance(pos(a),pos(b))
const nm=(a,b)=>Math.hypot((a[1]-b[1])*60,(a[2]-b[2])*49.5)

class Facility {
 constructor(kind,id){this.kind=kind;this.id=id;this.slots=new Map();this.traffic=new Set()}
 issue(f,t,msg){this.traffic.add(f.id);if(t>=0&&t<86400)log.push([round(t),f.id,this.kind,this.id,msg])}
 reserve(f,t,rwy,arriving){
  const slots=this.slots.get(rwy.key)||[]
  let at=t
  if(!arriving)for(const s of slots)if(at>s-65&&at<s+65)at=s+65
  slots.push(at);slots.sort((a,b)=>a-b);this.slots.set(rwy.key,slots)
  return at-t
 }
}
function facility(kind,id){
 const key=kind+' '+id
 if(!agents.has(key))agents.set(key,new Facility(kind,id))
 return agents.get(key)
}
function runway(k,p){
 let best=Infinity,result
 for(const [l,h,y,x,v,u] of airports[k]?.run||[]){
  const a=[0,y,x],b=[0,v,u],track=course(pos(a),pos(b))
  const along=Math.cos((track-p[5])*D)
  const len=nm(a,b)||.001,s=clamp((nm(p,a)**2+len**2-nm(p,b)**2)/(2*len*len),0,1)
  const error=nm(p,[0,y+s*(v-y),x+s*(u-x)])+.75*(1-Math.abs(along))
  if(error<best){best=error;result={key:l+'/'+h,name:along>0?l:h}}
 }
 return best<.45?result:null
}
function guides(f,air){
 // Keep bends without a named match, replace close samples with inferred fixes.
 let s=0
 const nodes=air.map((p,i)=>{
  if(i)s+=nm(p,air[i-1])
  return [s,p[1],p[2],p[3],p[4]]
 })
 const chosen=[nodes[0]]
 for(let i=1;i<nodes.length-1;i++){
  const n=nodes[i]
  if(n[0]-chosen.at(-1)[0]>(n[3]<12000?2:9)&&!f.route.some(r=>Math.abs(n[0]-r[0])<1.6))chosen.push(n)
 }
 chosen.push(nodes.at(-1))
 for(const [at,name,y,x] of f.route){
  const n=nodes.find(p=>p[0]>=at)||nodes.at(-1)
  chosen.push([at,y,x,n[3],n[4]])
 }
 chosen.sort((a,b)=>a[0]-b[0])
 return {chosen,parts:smoothPath(chosen)}
}
function simulate(f){
 const stopped=stationaryPath(f.real)
 if(stopped){f.stationary=true;f.sim=stopped;return}
 const real=f.real,a=real.findIndex(p=>p[3]!=null),b=real.findLastIndex(p=>p[3]!=null)
 const air=real.slice(a,b+1),{chosen,parts}=guides(f,air)
 let t=real[0][0],last=real[0],gs=last[4],alt=air[0][3]
 const sim=[last.slice()]
 function push(p,z,speed){
  if(t<=sim.at(-1)[0])return
  const h=dist(last,p)<6/1852?sim.at(-1)[5]:course(pos(last),pos(p))
  sim.push([t,p[1],p[2],z,round(speed),round(h)])
  last=p
 }
 function ground(i,takeoff){
  const p=real[i],length=dist(last,p)
  const roll=gs>32||p[4]>32||i===a||i===b+1
  const target=roll?(takeoff?Math.min(180,Math.max(gs+3,p[4])):Math.max(12,p[4])):p[4]<3?3:15
  const accel=roll?4:.95
  const next=gs<target?Math.min(target,Math.sqrt(gs*gs+7200*length*accel)):Math.max(target,Math.sqrt(Math.max(0,gs*gs-7200*length*accel)))
  t+=length<.001?clamp(p[0]-real[i-1][0],.1,12):7200*length/Math.max(4,next+gs)
  gs=next
  push(p,i===a?p[3]:null,gs)
 }
 if(a){
  const start=real.slice(0,a).findIndex(p=>p[4]>32)
  for(let i=1;i<=a;i++){
   if(i===Math.max(1,start<0?a:start))f.roll=sim.length-1
   ground(i,true)
  }
 }
 let [u,v]=wind(air[0],t)
 let tas=Math.max(45,Math.hypot(air[0][4]*Math.sin(air[0][5]*D)-u,air[0][4]*Math.cos(air[0][5]*D)-v))
 // Integrate each guide in short distance steps. Wind triangle constrains ground speed.
 for(let i=1;i<parts.length;i++){
  const n=chosen[i],before=chosen[i-1]
  const h0=course(pos(before),pos(n))*D
  ;[u,v]=wind(last,t)
  const desired=clamp(Math.hypot(n[4]*Math.sin(h0)-u,n[4]*Math.cos(h0)-v),40,550)
  for(const q of parts[i]){
   if(!inside(q.lon,q.lat,ring))continue
   const dest=[0,q.lat,q.lon],length=dist(last,dest)
   if(length<.00001)continue
   const count=Math.ceil(length/1.3)
   for(let j=count;j>0;j--){
    const target=[0,last[1]+(q.lat-last[1])/j,last[2]+(q.lon-last[2])/j]
    const h=course(pos(last),pos(target))*D
    const cross=u*Math.cos(h)-v*Math.sin(h)
    gs=Math.max(30,Math.sqrt(Math.max(0,tas*tas-cross*cross))+u*Math.sin(h)+v*Math.cos(h))
    const dt=3600*length/count/gs
    tas+=clamp(desired-tas,-1.5*dt,1.5*dt)
    alt+=clamp(n[3]-alt,-55*dt,48*dt)
    t+=dt
    push(target,round(alt),gs)
   }
  }
 }
 f.landing=sim.length
 for(let i=b+1;i<real.length;i++)ground(i,false)
 f.sim=sim
}
// Label taxi legs only where surface samples run along a named centerline.
function taxiRoute(airport,track){
 const names=[]
 if(!airport.lines)return ''
 airport.segs??=airport.lines.flatMap(([name,pts])=>name?pts.slice(1).map(([y,x],i)=>{
  const [a,b]=pts[i],dy=(y-a)*60,dx=(x-b)*49.5
  return {name,a,b,dy,dx,len:dy*dy+dx*dx}
 }):[])
 for(const p of track){
  if(p[4]<3||p[4]>32)continue
  let best=.014**2,match
  for(const {a,b,name,dy,dx,len} of airport.segs){
   if(!len)continue
   const y=(p[1]-a)*60,x=(p[2]-b)*49.5
   const u=clamp((y*dy+x*dx)/len,0,1)
   const error=(y-u*dy)**2+(x-u*dx)**2
   if(error<best&&Math.abs(Math.cos(p[5]*D)*dy+Math.sin(p[5]*D)*dx)>.83*Math.sqrt(len)){
    best=error;match=name
   }
  }
  if(match&&match!==names.at(-1))names.push(match)
 }
 return names.length?' via '+names.join(' → '):''
}
function controlSurface(f,arrival){
 const s=f.sim,i=arrival?f.landing:f.roll
 if(i==null||!s[i])return
 const key=(arrival?f.dest:f.origin)[0],airport=airports[key]
 if(!airport)return
 const p=s[i],r=runway(key,p),rw=r?' runway '+r.name:''
 const tower=facility(airport.tower?'Tower':'Advisory',key)
 const ground=facility(airport.tower?'Ground':'Advisory',key)
 if(arrival){
  if(r)tower.reserve(f,p[0],r,true)
  tower.issue(f,Math.max(s[0][0],p[0]-65),airport.tower?'Cleared to land'+rw+'.':'Arrival advisory'+rw+'.')
  const taxi=s.slice(i).find(q=>q[4]<28)
  if(taxi)ground.issue(f,taxi[0],airport.tower?'Exit runway. Taxi to parking'+taxiRoute(airport,s.slice(i))+'.':'Runway exit reported.')
 }else{
  ground.issue(f,s[0][0],airport.tower?'Taxi to'+(rw||' departure point')+taxiRoute(airport,s.slice(0,i+1))+'. Hold short.':'Taxi advisory'+rw+'.')
  const delay=r&&airport.tower?tower.reserve(f,p[0],r,false):0
  if(delay){
   tower.issue(f,p[0],'Hold position for runway traffic · '+round(delay)+' s.')
   f.wait=round(delay)
   for(let j=i+1;j<s.length;j++)s[j][0]+=delay
   s.splice(i+1,0,[p[0]+delay,p[1],p[2],null,0,p[5]])
   p[4]=0
  }
  tower.issue(f,p[0]+delay,airport.tower?'Cleared for takeoff'+rw+'.':'Departure advisory'+rw+'.')
 }
}
function controller(f,p){
 return facility(...geography(f,p,airports))
}
flights.forEach((f,id)=>{f.id=id;simulate(f)})
for(const f of flights)controlSurface(f,true)
for(const f of [...flights].sort((a,b)=>(a.sim[a.roll]?.[0]||0)-(b.sim[b.roll]?.[0]||0)))controlSurface(f,false)
for(const f of flights){
 if(f.stationary)continue
 // Transfer history is generated after all trajectory edits.
 // Thin the tangent arcs while retaining exact fix crossings.
 const fixes=new Set(f.route.map(p=>p[2]+','+p[3]))
 let t=-1e6
 f.sim=f.sim.filter((p,i,s)=>{
  if(p[0]>=86400||!inside(p[2],p[1],ring))return false
  if(i&&i<s.length-1&&p[3]!=null&&s[i-1][3]!=null&&s[i+1][3]!=null&&p[0]-t<8&&!fixes.has(p[1]+','+p[2]))return false
  t=p[0];return true
 })
 delete f.roll;delete f.landing
}
// 15-second screening. Distinct encounters are separated by at least 90s.
function screen(key,resolve=false){
 const buckets=Array.from({length:5760},()=>[]),seen=new Map()
 let count=0
 for(const f of flights){
  const ps=f[key]
  for(let j=Math.ceil(ps[0][0]/15);j<5760&&j*15<=ps.at(-1)[0];j++)buckets[j].push(f)
 }
 for(const [j,bucket] of buckets.entries()){
  const t=j*15,grid=new Map()
  for(const f of bucket){
   const p=sample(f[key],t)
   if(!p||p[3]==null||p[3]<10000)continue
   const x=Math.floor(p[1]*5),y=Math.floor(p[2]*4)
   for(let a=x-1;a<=x+1;a++)for(let b=y-1;b<=y+1;b++){
    for(const [g,q] of grid.get(a*10000+b)||[]){
     if(g.hex===f.hex||!insideLimits(dist(p,q),Math.abs(p[3]-q[3]),minima(p[3],q[3],false,'guard')))continue
     const pair=g.id*flights.length+f.id,prior=seen.get(pair)
     seen.set(pair,t)
     if(prior!=null&&t-prior<=90)continue
     count++
     if(!resolve)continue
     const agent=controller(f,p),start=t-75
     if(f.sim[0][0]>start||p[3]<18000||p[3]>41000||start<(f.lock||0))continue
     const base=sample(f.sim,start)
     if(!base||base[3]==null||Math.abs(base[3]-p[3])>300||f.sim.at(-1)[0]<t+150)continue
     const change=p[3]>=q[3]?1200:-1200
     const affected=f.sim.filter(r=>r[0]>=start&&r[0]<=t+150)
     if(affected.some(r=>r[3]==null||Math.abs(r[3]-p[3])>300))continue
     // Check candidate against other sampled traffic before committing.
     const offset=u=>change*clamp(Math.min((u-start)/60,(t+150-u)/60),0,1)
     let safe=true
     for(let k=j-5;k<=j+10&&k<buckets.length&&safe;k++){
      const point=sample(f.sim,k*15)
      for(const other of buckets[k]){
       if(other.hex===f.hex)continue
       const o=sample(other.sim,k*15)
       if(o&&o[3]!=null&&insideLimits(dist(o,point),Math.abs(o[3]-point[3]-offset(k*15)),minima(o[3],point[3]+offset(k*15),false,'guard'))){safe=false;break}
      }
     }
     const candidate={id:f.id,at:start,path:affected,kind:agent.kind,site:agent.id}
     if(!safe||authority(candidate,{flights,airports,log}))continue
     const trial=f.sim.map(r=>affected.includes(r)?[...r.slice(0,3),r[3]+round(offset(r[0])),...r.slice(4)]:r)
     if(guardPlan({flights},f,trial,start,t+150))continue
     for(const r of affected)r[3]+=round(offset(r[0]))
     f.lock=t+150
     agent.issue(f,start,(change>0?'Climb':'Descend')+' 1,200 ft for traffic '+g.call+'.')
     agent.issue(f,t+90,'Resume route altitude.')
    }
   }
   const cell=x*10000+y
   if(!grid.has(cell))grid.set(cell,[])
   grid.get(cell).push([f,p])
  }
 }
 return count
}
screen('sim',true)
function metrics(key){
 let miles=0,seconds=0,ground=0,landing=0,depart=0,kg=0,modeled=0
 for(const f of flights){
  const path=f[key],m=models[f.type]
  let fuel=0,len=0,taxi=0
  for(let i=1;i<path.length;i++){
   const p=path[i],q=path[i-1],dt=p[0]-q[0]
   len+=dist(q,p)
   if(p[3]==null||q[3]==null){
    if(p[3]!=null)depart++
    else if(q[3]!=null)landing++
    else taxi+=dt
    continue
   }
   if(!m||f.stationary&&key==='sim')continue
   const [u,v]=wind(p,p[0]),h=p[5]*D
   const tas=Math.hypot(p[4]*Math.sin(h)-u,p[4]*Math.cos(h)-v)
   const values=[.8*m.max-fuel,p[3],tas,60*(p[3]-q[3])/dt]
   fuel+=dt*fuelRate(m,...values.map((x,i)=>clamp(x,m.axes[i][0],m.axes[i].at(-1))))
  }
  const elapsed=path.at(-1)[0]-path[0][0]
  if(m&&fuel>0){modeled++;kg+=fuel}
  seconds+=elapsed;miles+=len;ground+=taxi
  f[key+'Stats']=[round(len*10)/10,round(elapsed),round(taxi),fuel?round(fuel):null]
 }
 return {miles:round(miles),hours:round(seconds/3600),surface:round(ground/60),landing,depart,kg:round(kg),modeled,encounters:screen(key)}
}
const stats={real:metrics('real'),sim:metrics('sim')}
for(const f of flights)for(const key of ['real','sim'])for(const p of f[key]){
 p[0]=round(p[0]*1000)/1000;const y=+p[1].toFixed(6),x=+p[2].toFixed(6);if(inside(x,y,ring)){p[1]=y;p[2]=x}
}
for(const a of Object.values(airports))delete a.segs
log.sort((a,b)=>a[0]-b[0])
const counts={aircraft:new Set(flights.map(f=>f.hex)).size,legs:new Set(flights.map(f=>f.hex+f.leg)).size,
 matched:flights.filter(f=>![f.origin[0],f.dest[0]].includes('?')).length,
 airports:Object.keys(airports).length,taxi:Object.values(airports).filter(a=>a.lines||a.surface?.some(s=>s[0]==='Taxiway')).length,
 agents:agents.size,holds:flights.filter(f=>f.wait).length,changes:flights.filter(f=>f.lock).length}
console.log(stats,counts,log.length)
const out=new URL('../public/ztl/',import.meta.url)
function save(name,data){
 fs.writeFileSync(new URL(name+'.json',out),gzipSync(JSON.stringify(data),{level:3}))
}
save('region',{airports,ring,stats,counts,log,flights:flights.map(({sim,real,...f})=>({...f,times:[real[0][0],real.at(-1)[0],sim[0][0],sim.at(-1)[0]]}))})
for(let i=0;i<flights.length;i+=500)save('paths'+i/500,flights.slice(i,i+500).map(f=>[f.real,f.sim]))
