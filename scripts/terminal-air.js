import {applies,restrictions,fit} from './procedure-data.js'
// Offline simulation only. Published horizontal fixes, modeled connections,
// speed, altitude and wake categories. No real clearance or aircraft limits.
import {distance,course,move,gfs,inside,fuelRate} from '../public/engine.js'
import {trajectory} from './fleet-route.js'
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const rad=Math.PI/180
const turn=(a,b)=>(b-a+540)%360-180
export const point=([lat,lon])=>({lat,lon})
const field=(s,n)=>Number(s.slice(0,n))+Number(s.slice(n,n+2))/60+Number(s.slice(n+2))/36000

// FAA STARDP rows carry one fix per record. Keep each published variant
// intact and skip fragments without an explicit airport association.
export function procedures(text,airports){
 const map=new Map()
 let path
 for(const row of text.split('\n')){
  const code=row.slice(38,50).trim(),key=row.slice(0,5)
  if(code)path={code,key,fixes:[]}
  if(!path||path.key!==key)continue
  if(row[13]!=='N'||row[21]!=='W'){path=null;continue}
  const name=row.slice(30,36).trim()
  const p={name,lat:field(row.slice(14,21),2),lon:-field(row.slice(22,30),3)}
  if(row.slice(10,12)==='AA'){
   const id=airports['K'+name]?'K'+name:name
   if(!airports[id]||distance(p,point(airports[id].p))>3||path.fixes.length<2)continue
   const k=key[0]+id
   if(!map.has(k))map.set(k,[])
   map.get(k).push({...path,fixes:path.fixes.map(f=>({...f,procedure:path.code}))})
  }else if(name&&Number.isFinite(p.lat+p.lon))path.fixes.push(p)
 }
 return map
}

export function performance(f,d,type){
 const heavy=/^(B74|B76|B77|B78|A3[0345]|MD11|DC10)/.test(f.type)
 const wake=f.type==='A388'?'Super':heavy||type?.mtow_kg>136000?'Heavy':d.slow<90?'Light':'Medium'
 const profile={...d,wake,typeModel:!!type}
 if(type){
  const wing=type.turn_model.wing_area_m2,mass=.8*type.mtow_kg
  const slow=clamp(Math.round(1.26*Math.sqrt(2*9.81*mass/(1.225*wing*2.3))/.514444),102,168)
  const ratio=type.turn_model.max_thrust_n*type.turn_model.engine_count/(mass*9.81)
  Object.assign(profile,{slow,tas:Math.round(type.cruise_mach*575),
   up:clamp(ratio*110,26,41),down:40})
 }
 return profile
}
export function fuel(path,model,type,frames){
 if(!model||!type)return null
 let mass=.8*model.max,kg=0,bounded=0,ground=0
 for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i],dt=b[0]-a[0]
  let flow
  if(a[3]==null||b[3]==null){
   flow=type.idle_kg_s
   if(a[4]<b[4]&&b[4]>35)flow=type.takeoff_kg_s
   ground+=flow*dt
  }else{
   const [u,v]=gfs(frames,{lat:a[1],lon:a[2],alt:a[3]},1794528000+a[0])
   const tas=Math.hypot(a[4]*Math.sin(a[5]*rad)-u,a[4]*Math.cos(a[5]*rad)-v)
   const args=[mass,a[3],tas,60*(b[3]-a[3])/dt]
   const values=args.map((x,j)=>clamp(x,model.axes[j][0],model.axes[j].at(-1)))
   if(values.some((x,j)=>x!==args[j]))bounded+=dt
   flow=fuelRate(model,...values)
  }
  if(!Number.isFinite(flow)||flow<=0)return null
  kg+=dt*flow;mass-=dt*flow
 }
 return {kg:Math.round(kg),ground:Math.round(ground),bounded:Math.round(bounded)}
}

export function runwayOptions(id,a,t,d,dep,frames){
 const [u,v]=gfs(frames,{...point(a.p),alt:a.p[2]},1794528000+t)
 const list=[]
 for(const [index,row] of a.run.entries()){
  const ends=[point(row.slice(2,4)),point(row.slice(4,6))],length=distance(...ends)
  const min=d.wake==='Super'?1.5:d.wake==='Heavy'?1.15:d.slow>=130?.94:d.slow>=100?.68:.36
  if(length<min)continue
  const choices=ends.map((a,j)=>{
   const b=ends[1-j],h=course(a,b),tail=u*Math.sin(h*rad)+v*Math.cos(h*rad)
   return {id,index,name:row[j],a,b,length,h,tail:+tail.toFixed(1),dep,wake:d.wake}
  })
  choices.sort((a,b)=>a.tail-b.tail)
  if(choices[0].name)list.push(choices[0])
 }
 return list.sort((a,b)=>a.tail-b.tail+b.length-a.length)
}

function candidates(r,other,db,useProcedures){
 if(!r)return [{fixes:[],cost:0}]
 // Work outwards for both directions. Reverse an arrival only while
 // evaluating its geometry. The aircraft flies it in published order.
 const sign=r.dep?1:-1,h=r.h+(r.dep?0:180)
 const end=move(r.a,r.h,r.length*(r.dep?.64:.09))
 const extension=move(end,h,r.dep?2.5:6)
 const prefix=[{...end,name:r.name},{...extension,name:r.dep?'CLIMB':'FINAL'}]
 const routes=[]
 const add=(points,code,branch)=>{
  const fixes=[...prefix,...points]
  if(branch?.climb)fixes[1]={...fixes[1],limit:{min:branch.climb}}
  const path=[...fixes,other]
  let length=0,penalty=0,prev
  for(let i=1;i<path.length;i++){
   const a=path[i-1],b=path[i],len=distance(a,b),heading=course(a,b)
   if(len<.45)return
   const bend=prev==null?0:Math.abs(turn(prev,heading))
   if(bend>135||i===2&&bend>(sign===1?85:65))return
   length+=len;penalty+=(bend/40)**2
   prev=heading
  }
  const direct=distance(end,other)
  if(length>direct+Math.max(22,direct*.5))return
  routes.push({fixes:r.dep?fixes:fixes.reverse(),code,branch:branch?.runway,cost:length+penalty+(code?0:35)})
 }
 if(useProcedures)for(const p of db.get((r.dep?'D':'S')+r.id)||[]){
  if(applies(p.runway,r.name))add(r.dep?p.fixes:[...p.fixes].reverse(),p.code,p)
 }
 add([])
 for(const dir of [-1,1]){
  const base=move(extension,h,4),side=move(base,h+dir*80,8)
  add([{...move(extension,h+dir*48,6),name:'VECTOR'}])
  add([{...base,name:'VECTOR'},{...side,name:'VECTOR'}])
  add([{...base,name:'VECTOR'},{...side,name:'VECTOR'},{...move(side,h+180,14),name:'VECTOR'}])
 }
 return routes.sort((a,b)=>a.cost-b.cost)
}

// Tangential fly-by arcs at terminal junctions. Limit speed in tight turns
// and keep a straight runway extension on either end.
export function flyBy(points,d,ring){
 const line=[],fixes=[]
 let length=0
 function append(p,limit){
  const a=line.at(-1)
  if(!a){line.push({...p,s:0});return true}
  const ds=distance(a,p)
  if(ds<.0002)return true
  const n=Math.ceil(ds/(d.tas<170?1:2))
  for(let j=1;j<=n;j++){
   const lat=a.lat+(p.lat-a.lat)*j/n,lon=a.lon+(p.lon-a.lon)*j/n
   if(!inside(lon,lat,ring))return false
   line.push({lat,lon,s:length+ds*j/n,limit:j===n?limit:undefined})
  }
  length+=ds
  return true
 }
 append(points[0])
 for(let i=1;i<points.length-1;i++){
  const a=points[i-1],p=points[i],b=points[i+1]
  const h=course(p,a)+180,angle=turn(h,course(p,b))
  const seg=Math.min(distance(a,p),distance(p,b))
  if(seg<.3||Math.abs(angle)>141)return
  if(Math.abs(angle)<4){
   if(!append(p))return
  }else{
   const tan=Math.tan(Math.abs(angle)*rad/2)
   const radius=Math.min(d.slow<100?1.2:4.5,.46*seg/tan)
   const speed=Math.min(d.tas,Math.sqrt(1852*radius*9.81*Math.tan(24*rad))/.514444)
   if(speed<d.slow*.93)return
   const start=move(p,h+180,radius*tan)
   const offset=90*Math.sign(angle),center=move(start,h+offset,radius)
   if(!append(start,speed))return
   const steps=Math.ceil(Math.abs(angle)/8)
   for(let k=1;k<=steps;k++)if(!append(move(center,h-offset+angle*k/steps,radius),speed))return
  }
  fixes.push({p,s:length,at:line.length-1})
 }
 if(!append(points.at(-1))||length>Math.max(1.6*d.length,d.length+25))return
 return {line,length,fixes}
}

export function* airPlans(d,plan,dep,arr,db,frames,ring,limit=2){
 const use=d.slow>=110
 const starts=candidates(dep,d.b,db,use),ends=candidates(arr,d.a,db,use)
 const pairs=[]
 for(const s of starts.slice(0,8))for(const e of ends.slice(0,8))pairs.push({s,e,cost:s.cost+e.cost})
 let count=0
 for(const {s,e} of pairs.sort((a,b)=>a.cost-b.cost)){
  const left=dep?s.fixes:[d.a],right=arr?e.fixes:[d.b]
  const from=left.at(-1),to=right[0]
  // Retain compatible Phase 2 en-route waypoints between terminal fixes.
  const mid=plan.route.map(([,name,lat,lon])=>({name,lat,lon})).filter(p=>
   distance(d.a,p)>distance(d.a,from)+10&&distance(d.b,p)>distance(d.b,to)+10&&
   distance(from,p)+distance(p,to)<distance(from,to)*1.05)
  for(const via of mid.length?[mid,[]]:[[]]){
   const points=[...left,...via,...right]
   const g=flyBy(points,d,ring)
   if(!g)continue
   const limits=restrictions(g)
   if(!limits)continue
   const profile={...d,a:{...d.a,...points[0]},b:{...d.b,...points.at(-1)}}
   const result=trajectory(profile,g,frames,plan)
   if(!result||limits.length&&!fit(result.path,limits,d))continue
   result.route.forEach((r,i)=>{r[4]=g.fixes[i].p.procedure||'Modeled'})
   yield {limits,sidBranch:s.branch,starBranch:e.branch,air:result.path,route:result.route,sid:s.code,star:e.code,dep,arr}
   count++
   break
  }
  if(count>=limit)return
 }
}

// Insert a level racetrack tangential to the inbound track. Retain the
// original entry state and resume the approach on its own shifted clock.
export function hold(path,ring,dir=1){
 const end=path.at(-1)
 const i=path.findLastIndex(p=>p[3]>end[3]+4500&&p[3]<end[3]+14500&&p[4]>=125&&p[4]<=270&&
  end[0]-p[0]>330&&p[0]-path[0][0]>75)
 if(i<1)return
 const [t,y,x,z,v,h]=path[i]
 const radius=(v*.514444)**2/(9.81*Math.tan(23*rad))/1852
 const start={lat:y,lon:x},rows=[]
 let p=start,head=h,at=t
 function step(q,track){
  at+=distance(p,q)*3600/v
  rows.push([+at.toFixed(3),+q.lat.toFixed(6),+q.lon.toFixed(6),z,v,+((track+720)%360).toFixed(1)])
  p=q
 }
 for(let j=0;j<2;j++){
  const center=move(p,head+90*dir,radius)
  for(let k=1;k<=18;k++)step(move(center,head+(k*10-90)*dir,radius),head+k*10*dir)
  head+=180*dir
  step(j?start:move(p,head,v/60),head)
 }
 if(rows.some(r=>!inside(r[2],r[1],ring)))return
 const seconds=rows.at(-1)[0]-t
 return {at:t,seconds,path:[...path.slice(0,i+1),...rows,...path.slice(i+1).map(r=>[+(r[0]+seconds).toFixed(3),...r.slice(1)])]}
}
