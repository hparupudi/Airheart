// All permits here belong to a counterfactual replay. They are deliberately
// separate from world.separationEvidence and the verified-only evaluator.
import {sample} from './sample.js'
import {radar,procedure} from './separation-rules.js'
import {stationWeather} from './weather.js'
import {finalAxis,projection,nm,hubs,hubOf} from './sector-map.js'
import {simulateWake} from './wake-sim.js'

export const scenario=Object.freeze({
 sites:Object.freeze(['KATL','KCLT']),from:0,until:86400,range:30,ceiling:12000,
 // Explicit simulation permits, never historical runway authorizations.
 fusion:true,towerVisual:true,parallel:true,visual:true,monitor:true,
 pairs:Object.freeze(['KATL 26R/27L','KATL 08L/09R','KCLT 01L/01R','KCLT 01L/36','KCLT 01R/36',
  'KCLT 18/19R','KCLT 19L/19R','KCLT 18/19L'])
})
export function terminalPermit(profile,hub,start,end){
 if(!profile?.sites?.includes(hub)||!Object.hasOwn(hubs,hub)||profile.fusion!==true||
   !(start>=profile.from&&end<=profile.until&&end>start))return
 return {mode:'fusion',identified:true,trk:false,isr:false,symbol:true,authorized:true,coordinated:true}
}
export function clearWeather(m,agl){
 if(!m||m.missing||!(m.visibilitySM>=8))return false
 const clear=/\b(CLR|SKC|CAVOK)\b/.test(m.text)
 const bases=[...m.text.matchAll(/\b(?:VV|OVC|BKN|SCT|FEW)(\d{3})/g)].map(x=>Number(x[1])*100)
 return (bases.length?Math.min(...bases)>agl+1000:clear)&&!/(?:TS|SHRA|\bRA\b|\bFG\b|\bBR\b)/.test(m.text)
}
function points(pair,e){
 const times=new Set([e.start,e.t,e.end])
 for(const f of pair)for(const p of f.sim)if(p[0]>e.start&&p[0]<e.end)times.add(p[0])
 for(let t=e.start+3;t<e.end;t+=3)times.add(t)
 return [...times].sort((a,b)=>a-b).map(t=>pair.map(f=>sample(f.sim,t)))
}
function established(rows,pair,hub){
 const axes=[]
 for(const [i,f] of pair.entries()){
  const axis=finalAxis(rows[0][i],hub)?.axis
  if(!axis||!rows.every(r=>finalAxis(r[i],hub)?.axis===axis))return
  const scheduled=f.sectorModel&&f.terminal?.events.find(e=>e.id===hub&&!e.dep&&Math.abs(e.at-rows.at(-1)[i][0])<600)
  if(scheduled&&(scheduled.runway!==axis.name||f.runwayChecks?.[f.terminal.events.indexOf(scheduled)]?.status!=='validated'))return
  const before=sample(f.sim,rows[0][i][0]-5)
  if(finalAxis(before,hub)?.axis!==axis||before[3]<=rows.at(-1)[i][3])return
  axes.push(axis)
 }
 if(axes[0].strip===axes[1].strip||Math.abs(axes[0].heading-axes[1].heading)>2)return
 const spacing=Math.abs(projection([0,axes[1].lat,axes[1].lon],axes[0]).cross)*6076.12
 if(spacing<2500)return
 return {axes,spacing}
}
const asPlane=(p,f,axis)=>({lat:p[1],lon:p[2],baro:p[3],track:p[5],type:f.type,call:f.call,
 runway:axis?.name,approach:!!axis,phase:axis?'Arrival':null})
function wakeSafe(rows,pair,axes){
 return rows.every(r=>{
  const [a,b]=r.map((p,i)=>asPlane(p,pair[i],axes?.[i]))
  const w=simulateWake(a,b,{space:{controlling:'B'}})
  return w.known&&!w.applicable&&w.categoryA.weightClass&&w.categoryB.weightClass&&
   !w.reason.includes('incomplete')&&!w.reason.includes('missing')
 })
}
// The pilot model must be able to keep the other aircraft forward of
// the wing throughout. This geometric proxy cannot establish actual sight.
function forward(a,b){
 const bearing=Math.atan2((b[2]-a[2])*Math.cos(a[1]*Math.PI/180),b[1]-a[1])*180/Math.PI
 return Math.abs((bearing-a[5]+540)%360-180)<85
}
function visualWindow(pair,e,hub,field,rows){
 // No pilot reports are read from the archive. The modeled pilot can
 // accept only with a continuous, non-merging sight line and ample visibility.
 if(e.minH<.75||e.duration>120||e.duration<4)return false
 for(const time of [e.start-1,e.end+1]){
  const [a,b]=pair.map(f=>sample(f.sim,time))
  if(a?.[3]==null||b?.[3]==null||nm(a,b)<3&&Math.abs(a[3]-b[3])<1000)return false
 }
 return rows.every(([a,b])=>Math.max(a[3],b[3])<=10000&&nm(a,b)<=5.1&&
  clearWeather(stationWeather(hub,a[0]),Math.max(a[3],b[3])-field[2]))
}
export function terminalDecision(row,pair,posts,world,profile=scenario){
 const e=row.event,hub=hubOf(posts[0]),c=terminalPermit(profile,hub,e.start,e.end)
 if(!c||hubOf(posts[1])!==hub||row.classification!=='MODELED_SHORTFALL'||
   row.flightRules.some(r=>r.rule!=='IFR')||e.issues.length||row.wake?.applicable)return
 const field=world.airports[hub].p,rows=points(pair,e)
 if(!rows.every(r=>r.every(p=>p&&Number.isFinite(p[3])&&p[3]<=profile.ceiling&&
   nm(p,[0,...field])<=profile.range)))return
 const z=Math.max(...rows.flatMap(r=>r.map(p=>p[3])))
 const radarMin=radar(c,z)?.h
 if(radarMin!==3||!wakeSafe(rows,pair))return
 if(e.minH>=radarMin)return {mode:'terminal radar',hub,h:radarMin}
 const final=established(rows,pair,hub)
 const aircraft=rows[0].map((p,i)=>asPlane(p,pair[i],final?.axes[i]))
 if(profile.parallel&&profile.monitor&&final&&wakeSafe(rows,pair,final.axes)){
  const {axes,spacing}=final,independent=spacing>=4300
  const authorized=profile.pairs?.includes(hub+' '+axes.map(a=>a.name).sort().join('/'))===true
  // Hold distinct centerlines over the entire encounter, including at
  // intermediate vertices. A turn-on or a crossing loses parallel credit.
  const staggered=rows.every(([a,b])=>Math.sign(projection(a,axes[0]).along-projection(b,axes[1]).along)===
    Math.sign(projection(rows[0][0],axes[0]).along-projection(rows[0][1],axes[1]).along))
  const ctx={...c,spacing,parallel:true,published:authorized,monitored:true,sameFinalProtected:true,
   established:true,ntz:independent,dual:independent,staggered,procedure:independent?'independent':'dependent'}
  const result=procedure(ctx,...aircraft,z,e.minH,e.minV,{h:0})
  if(result&&e.minH>=result.h)return {mode:'parallel '+ctx.procedure,hub,h:result.h,runways:axes.map(a=>a.name)}
 }
 if(profile.visual&&row.wake?.categoryA?.cwt&&row.wake.categoryB?.cwt&&
   ![row.wake.categoryA.cwt,row.wake.categoryB.cwt].includes('A')&&visualWindow(pair,e,hub,field,rows)){
  const observer=rows.every(([a,b])=>forward(a,b))?0:rows.every(([a,b])=>forward(b,a))?1:null
  if(observer!=null)return {mode:'pilot visual',hub,h:0,requiresReadback:true,observer}
 }
}
// Complete the simulated exchange only after both agents and the pilot
// model accept. No pair gets credit from the airport weather report alone.
export function visualAccepted(exchange){
 if(!Number.isFinite(exchange?.z)||!Number.isFinite(exchange?.nm)||!Number.isFinite(exchange?.ft)||!exchange?.inSight||!exchange.trafficIssued||!exchange.acknowledged||!exchange.otherAdvised)return false
 return !!procedure({...exchange,mode:'fusion',isr:false,symbol:true,trk:false,identified:true,
  procedure:'visual',authorized:true,coordinated:true}, {},{},exchange.z,exchange.nm,exchange.ft,{h:0})
}
