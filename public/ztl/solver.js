import {legacyOnly} from './scope.js'
import {sample,pos} from './sample.js'
import {distance} from '../engine.js'
import {active,owner} from './traffic.js'
import {makePlan} from './maneuver.js'
import {checkPlan} from './check-plan.js'
export function solve(e,w){
 legacyOnly(w)
 if(!active(e,w.flights,w.log))return {clear:true}
 const trials=[],failed=new Set(),air=e.type==='air'
 const span=e.end-e.t
 const options=air?[{altitudeFt:1000},{altitudeFt:-1000},{altitudeFt:2000},{altitudeFt:-2000},{altitudeFt:3000},{altitudeFt:-3000},{speedKt:-40},{speedKt:40},{turnDeg:25},{turnDeg:-25},...[1000,-1000,2000,-2000].map(altitudeFt=>({altitudeFt,level:true}))]:[...(e.type==='surface'?[5,-5,10,-10,15,-15,25,-25,40,-40].map(taxiShiftSec=>({taxiShiftSec})):[]),...[15,30,60,90,120].map(delaySec=>({delaySec}))]
 let tried=0
 for(const opt of options)for(const id of e.ids){
  const leadSec=air?Math.min(opt.level?140:opt.altitudeFt?75:150,Math.floor(e.t-w.flights[id].sim[0][0])):0
  const durationSec=Math.min(Math.floor(w.flights[id].sim.at(-1)[0]-e.t+leadSec),opt.level?leadSec+span+140:opt.altitudeFt?leadSec+span+75:leadSec+span+150)
  tried++
  const action=makePlan(e,id,{leadSec,durationSec,...opt},w)
  const result=checkPlan(action,e,w)
  if(result.ok)return {plan:result,tried}
  trials.push([e.ids.indexOf(id),opt,leadSec,durationSec,result.reason])
  failed.add(result.reason)
 }
 return {failed:[...failed],tried,trials}
}
export function describe(e,w){
 legacyOnly(w)
 const {flights,airports}=w
 const pair=e.ids.map(i=>flights[i])
 const state=(f,t)=>{
  const p=sample(f.sim,t)
  return p?[+p[1].toFixed(4),+p[2].toFixed(4),p[3]==null?null:Math.round(p[3]),Math.round(p[4]),Math.round(p[5])]:null
 }
 const times=[-180,-120,-60,0,30,60,120,180,240]
 const aircraft=pair.map((f,i)=>{
  const p=sample(f.sim,e.t)||f.sim[0]
  const fixes=f.route.map(r=>[r[1],r[2],r[3],r[4],distance(pos(p),{lat:r[2],lon:r[3]})]).sort((a,b)=>a[4]-b[4]).slice(0,6)
  return {index:i,type:f.type,origin:f.origin[0],destination:f.dest[0],nearbyFixes:fixes.map(r=>r.slice(0,4)),
   availableSeconds:[Math.ceil(f.sim[0][0]-e.t),Math.floor(f.sim.at(-1)[0]-e.t)],
   states:times.map(s=>state(f,e.t+s)),assigned:owner(f,e.t,airports,w)||null}
 })
 const site=e.site||aircraft[0].assigned?.[1]
 const field=airports[site]
 return {mode:'legacy counterfactual',date:'2026-11-13',event:e.type,utcSeconds:e.t,spanSec:e.end-e.t,times,aircraft,
  runway:e.rw||null,slotGap:e.gap??null,runways:field?.run.map(r=>r.slice(0,2))||[],
  failed:e.failed,tried:e.tried}
}
