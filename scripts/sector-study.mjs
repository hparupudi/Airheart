// Inferred baseline, sector policies on fixed paths, and isolated maneuver trials.
// Historical assess() is unchanged. Inferred and Monte Carlo overlays are simulated.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {loadSectorWorld} from './sector-world.mjs'
import {analyze} from '../public/ztl/encounters.js'
import {limits,sectorReplay} from '../public/ztl/sector-agents.js'
const out=process.argv[2]||'/tmp/airheart-sectors'
mkdirSync(out,{recursive:true})
const {w,hashes,loadLuna}=loadSectorWorld()
const {flights}=w
import assert from 'node:assert/strict'
import {scenario} from '../public/ztl/sector-rules.js'
import {sectorTrials} from '../public/ztl/sector-trials.js'
// Optional fourth argument is an archived sector run on the identical package.
const reference=process.argv[3]
if(reference&&reference===out)throw Error('Use a separate directory for comparison')
const previous=file=>JSON.parse(readFileSync(reference+'/'+file+'.json','utf8'))
const summary={}
function compare(name,episodes){
 const inputs=previous('inputs')
 for(const [k,v] of Object.entries(hashes))assert.equal(inputs.hashes[k],v,'Different input '+k)
 const old=previous(name)
 assert.equal(old.stats.raw,episodes.length)
 const id=e=>[...e.ids,e.t].join('/')
 const flags=new Set(old.decisions.filter(d=>d.mode==='retained').map(id))
 assert.equal(flags.size,old.stats.after)
 const result={before:flags.size,supportedBefore:0,removed:0,added:0,removedSupported:0,addedSupported:0}
 for(const e of episodes){
  const was=e.previousFlag=flags.delete(id(e)),flag=e.raw==='MODELED_SHORTFALL'
  if(was&&e.supported)result.supportedBefore++
  if(was===flag)continue
  const change=flag?'added':'removed'
  result[change]++
  if(e.supported)result[change+'Supported']++
 }
 assert.equal(flags.size,0,'Prior events missing from current scan')
 return result
}
const save=(name,data)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(data,null,1)+'\n')
async function side(key,name){
 const world={...w,flights:flights.map(f=>({...f}))}
 const report=await analyze(world,key)
 const replay=sectorReplay(report,world,key)
 const {roles,effects,agents,baseline,counts,handoffs,decisions,moves,assignments}=replay
 const transfers=handoffs.filter(m=>m.outcome==='transferred').length
 const byHub={}
 for(const d of decisions)if(d.hub){
  const group=byHub[d.hub]??={}
  group[d.mode]=(group[d.mode]||0)+1
 }
 const sites=new Set(agents.map(a=>a.site))
 assert.ok(agents.every(a=>a.peak<=a.limit),'Controller over capacity')
 assert.equal(agents.reduce((sum,a)=>sum+(a.actions.acquired||0),0),assignments.length+transfers)
 const episodes=replay.rows.map(r=>({
  ids:r.event.ids,calls:r.event.callsigns,t:r.event.t,start:r.event.start,end:r.event.end,
  rules:r.flightRules.map(f=>f.rule),raw:r.rawClassification,result:r.classification,
  supported:r.classification!=='INSUFFICIENT_TELEMETRY',issues:r.event.issues,maxGap:r.event.maxGap,
  tower:r.tower,decision:r.sector?.mode
 }))
 const comparison=reference?compare(name,episodes):undefined
 const rawFlags=replay.rawCounts.MODELED_SHORTFALL||0
 const stats=summary[name]={raw:report.events.length,before:baseline.MODELED_SHORTFALL,after:roles.conflict,rawFlags,unsupportedFlags:rawFlags-roles.conflict,review:roles.unresolved,comparison,effects,
  byHub,agents:agents.length,sites:sites.size,relief:agents.length-sites.size,transfers,retained:handoffs.length-transfers,counts}
 if(comparison){
  assert.equal(comparison.before-comparison.removed+comparison.added,rawFlags)
  assert.equal(comparison.supportedBefore-comparison.removedSupported+comparison.addedSupported,roles.conflict)
 }
 save(name+'-episodes',episodes)
 save('tower-coverage',replay.coverage)
 console.log(name,stats)
 assert.equal(roles.cleared+roles.conflict+roles.unresolved,report.events.length)
 if(key==='sim'){
  const changes=sectorTrials(replay,world)
  stats.trials=changes
  console.log('Trials',changes.edits.length,changes.rejections)
  if(changes.edits.length){
   const revised={...world}
   const rescan=await analyze(revised,key)
   const after=sectorReplay(rescan,revised,key)
   stats.afterTrials=after.roles.conflict
   stats.rawAfterTrials=after.rawCounts.MODELED_SHORTFALL
   stats.revisedRaw=rescan.events.length
   const identity=r=>[...r.event.ids,r.event.start,r.event.end].join('/')
   const conflicts=r=>r.classification==='MODELED_SHORTFALL'
   const old=new Set(replay.rows.filter(conflicts).map(identity))
   const next=new Set(after.rows.filter(conflicts).map(identity))
   stats.newConflicts=[...next].filter(k=>!old.has(k)).length
   stats.removed=[...old].filter(k=>!next.has(k)).length
   const priorFlags=new Set(replay.rows.filter(r=>r.rawClassification==='MODELED_SHORTFALL').map(identity))
   assert.ok(after.rows.every(r=>r.rawClassification!=='MODELED_SHORTFALL'||priorFlags.has(identity(r))),'New or moved flag before telemetry filtering')
   assert.equal(stats.newConflicts,0,'New or moved modeled episodes, reject run')
   assert.equal(rescan.events.length,report.events.length-stats.removed,'Unexpected geometric changes')
   assert.ok(changes.edits.every(edit=>!after.decisions.some(d=>d.ids.join('/')===edit.pair.join('/')&&d.t===edit.encounter)),'Unresolved trial')
   save(name+'-paths',changes.edits.map(edit=>({...edit,path:world.flights[edit.id].sim})))
   save(name+'-revised',{decisions:after.decisions,agents:after.agents,handoffs:after.handoffs,moves:after.moves,assignments:after.assignments})
  }
 }
 stats.afterTrials??=stats.after
 save(name,{stats,agents,moves,handoffs,decisions,assignments})
 save('summary',summary)
}
await side('real','ADS-B')
await side('sim','Plan')
if(loadLuna())await side('sim','Luna')
save('inputs',{hashes,scenario,limits,date:'2026-11-13'})
