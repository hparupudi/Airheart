import {legacyOnly} from './public/ztl/scope.js'
import {guide} from './guide.js'
import {planning} from './planning.js'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {gfs,distance,course} from './public/engine.js'
import {pos,sample} from './public/ztl/sample.js'
import {centerContext} from './artcc-retrieval.js'
import {retrieve} from './retrieval.js'
const {frames,metar,types}=JSON.parse(gunzipSync(readFileSync(new URL('./manuals/environment.json.gz',import.meta.url))))
const round=Math.round
export function expand(c,e,w){
 legacyOnly(w)
 const pair=e.ids.map(id=>w.flights[id])
 const get=(f,d=0)=>sample(f.sim,e.t+d)
 const fields=new Set(),operations=[]
 const details=pair.map((f,i)=>{
  const p=get(f)||f.sim[0],l=get(f,-15),r=get(f,15),m=types[f.type]
  for(const k of [e.site,f.origin[0],f.dest[0]])if(w.airports[k]&&(k===e.site||distance(pos(p),pos([0,...w.airports[k].p]))<55))fields.add(k)
  for(const row of w.log){
   if(row[1]!==f.id||row.caseId!=null)continue
   operations.push([row[0]-e.t,i,row[2],row[3],row[4].split(' for traffic')[0]])
  }
  const wind=gfs(frames,{...pos(p),alt:p[3]??0},1794528000+e.t)
  const route=f.route.map(q=>[q[1],q[4]||null,q[2],q[3]])
  return {index:i,originEvidence:f.origin[1],destinationEvidence:f.dest[1],
   verticalRateFpm:l?.[3]!=null&&r?.[3]!=null?round((r[3]-l[3])*2):null,
   GFSwindEastNorthKt:wind.map(round),inferredRouteFixAirwayLatLon:route,
   model:m?{name:m.name,defaultEngine:m.engine,count:m.turn_model?.engine_count,mtowKg:m.mtow_kg,cruiseMach:m.cruise_mach}:null,
   occupiedManeuverWindows:(f.windows||[]).map(win=>win.map(u=>u-e.t)),
   segmentFuelEstimateKg:f.simStats[3]}
 })
 const weather=[...fields].map(k=>{
  const obs=metar[k]?.findLast(([time])=>time<=e.t&&e.t-time<=5400)
  return {field:k,positionElevation:w.airports[k].p,approach:w.airports[k].app,metar:obs?.[1]||null,ageSec:obs?e.t-obs[0]:null}
 })
 const field=w.airports[e.site]
 if(field){
  c.runwayGeometry=field.run
  c.taxiways=[...new Set((field.lines||[]).map(l=>l[0]).filter(Boolean))]
 }
 c.movementWindows=pair.map(f=>{
  const z=f.sim
  const changes=z.filter((p,i)=>!i||(p[3]==null)!==(z[i-1][3]==null))
  return {phases:changes.map(p=>[Math.ceil(p[0]-e.t),p[3]==null?'surface':'air']),
   runwayEvents:w.log.filter(r=>r[1]===f.id&&r[2]==='Tower'&&r[4].startsWith('Cleared')).map(r=>[r[0]-e.t,r[3],r[4]]),
   slowPoints:z.filter(p=>p[3]==null&&p[4]<=8&&p[0]<e.t).map(p=>[+(p[0]-e.t).toFixed(3),p[4]])}
 })
 const {closest,actions,brief}=planning(e,w)
 c.planning=brief
 operations.sort((a,b)=>a[0]-b[0])
 c.facilityEvents=actions
 const separation=[]
 for(let dt=e.type==='air'?-120:-30;dt<=Math.min(600,e.end-e.t+120);dt+=e.type==='air'?15:5){
  const [p,q]=pair.map(f=>get(f,dt))
  if(p&&q)separation.push([dt,+distance(pos(p),pos(q)).toFixed(3),round(course(pos(p),pos(q))),p[3]!=null&&q[3]!=null?q[3]-p[3]:null])
 }
 c.details={pair:details,operations,weather,separation,screenedTraffic:closest.length,
  closestTraffic:closest,failedTrials:e.trials}
 if(e.kind==='ARTCC'){
  const {facts,passages}=centerContext(c)
  c.artcc=facts
  c.passages=passages
 }else c.passages=retrieve(e.kind,c)
 c.decisionGuide=guide(e,w,brief)
 return c
}
