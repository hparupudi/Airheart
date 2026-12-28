import {mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {loadSectorWorld} from './sector-world.mjs'
import {runControllers,controlledWorld} from '../public/ztl/sector-loop.js'
import {sectorReplay} from '../public/ztl/sector-agents.js'
import {analyze} from '../public/ztl/encounters.js'

const out=process.argv[2]||'/tmp/airheart-prediction'
const seconds=Number(process.argv[3]||600)
const arm=process.argv[4]||'all'
if(!['Plan','Luna','ADS-B','all'].includes(arm))throw Error('Unknown study arm')
mkdirSync(out,{recursive:true})
const save=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,1)+'\n')
const {w,loadLuna,hashes}=loadSectorWorld()
const summary={}
const monitor=process.argv[5]==='monitor'
const pair=e=>e.ids.join('/')
const overlaps=(a,b)=>a.start<=b.end&&b.start<=a.end
async function score(world,key){
 const report=await analyze(world,key)
 const replay=sectorReplay(report,world,key)
 return {geometric:report.events.length,review:replay.roles.unresolved,
  conflicts:replay.rows.filter(r=>r.classification==='MODELED_SHORTFALL').map(({event:{ids,start,end,t}})=>({ids,start,end,t}))}
}
function byPair(events){
 const map=new Map()
 for(const e of events){
  const k=pair(e)
  if(!map.has(k))map.set(k,[])
  map.get(k).push(e)
 }
 return map
}
async function study(name,key){
 const run=runControllers(w,key,{seconds,monitor})
 let step
 do{step=run.next()}while(!step.done)
 const {orders,alerts,stats,desks,transfers}=step.value
 assert.ok(desks.every(d=>d.peak<=d.limit))
 console.log(name,stats,alerts.length,orders.length)
 save(name+'-actions',{seconds,monitor:monitor||key==='real',orders,stats,desks,transfers,alerts})
 const revised=controlledWorld(w,step.value)
 assert.ok(w.flights.every((f,i)=>f.real===revised.flights[i].real&&(f.simSource==='model'||f.sim===revised.flights[i].sim)))
 const baseline=await score(w,key)
 const updated=stats.accepted?await score(revised,key):baseline
 const initial=byPair(baseline.conflicts),final=byPair(updated.conflicts),warnings=byPair(alerts)
 const unmatched=(rows,other)=>rows.filter(e=>!(other.get(pair(e))||[]).some(x=>overlaps(e,x)))
 const gone=unmatched(baseline.conflicts,final),added=unmatched(updated.conflicts,initial)
 // A warning may explain at most one episode. Score each pair in time order.
 const early=[],used=new Set()
 for(const e of [...baseline.conflicts].sort((a,b)=>a.start-b.start)){
  const alert=warnings.get(pair(e))?.find(x=>!used.has(x)&&x.at<e.start&&Math.abs(x.entry-e.start)<=60)
  if(alert){
   used.add(alert)
   early.push(e.start-alert.at)
  }
 }
 early.sort((a,b)=>a-b)
 const actions={}
 for(const o of orders)if(o.confirmed)actions[o.kind]=(actions[o.kind]||0)+1
 const result=summary[name]={seconds,alerts:alerts.length,transfers,actions,...stats,early:early.length,
  over120:early.filter(t=>t>120).length,over300:early.filter(t=>t>300).length,medianLead:early[Math.floor(early.length/2)]??null,
  previous:baseline.conflicts.length,after:updated.conflicts.length,previousGeometric:baseline.geometric,
  afterGeometric:updated.geometric,previousReview:baseline.review,afterReview:updated.review,
  removedOrShifted:gone.length,newOrShifted:added.length}
 save(name+'-audit',{result,gone,added})
 save('summary',{hashes,summary})
 console.log(result)
}
if(arm==='all'||arm==='Plan')await study('Plan','sim')
if(arm==='all'||arm==='Luna'){
 if(loadLuna())await study('Luna','sim')
 else if(arm==='Luna')throw Error('Saved review unavailable')
}
if(arm==='all'||arm==='ADS-B')await study('ADS-B','real')
