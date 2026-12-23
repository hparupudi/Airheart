import test from 'node:test'
import assert from 'node:assert/strict'
import {loadWorld,queue,dispatch,requestBody} from '../dispatch.js'
import {planning,gaps,schedule} from '../planning.js'
import {slot} from '../public/ztl/traffic.js'
import {runway} from '../public/ztl/verify.js'
const world=loadWorld()
const allowed=(intervals,x)=>intervals.some(([a,b])=>a<=x&&x<=b)
test('Slot windows include exactly 65 seconds and respect fractional times',()=>{
 for(const base of [70,66.45])for(const slots of [[0,130,310.25],[10.6,10.6],[]]){
  const ranges=gaps(slots,base,-120,930)
  for(let d=-120;d<=930;d++){
   assert.equal(allowed(ranges,d),slots.every(t=>Math.abs(base+d-t)>=65))
  }
 }
})
test('DAL1302 gets DAL2435, the blocked +120 shift, uncapped traffic, and taxi connections',()=>{
 const e=queue[183],{closest,brief:b,actions}=planning(e,world)
 const run=b.runways
 const me=run.pairSlots.find(a=>a.aircraft===1)
 assert.equal(world.flights[e.ids[1]].call,'DAL1302')
 assert.equal(me.slotSec,59)
 assert.equal(me.strip,'KATL/9L')
 assert.ok(run.byStrip[me.strip].includes(124))
 const blocking=run.linked.find(r=>r[0]===124&&r[3]==='27R')
 assert.equal(world.flights[Number(blocking[1].slice(1))].call,'DAL2435')
 assert.equal(allowed(me.soloSlotShiftSec,120),false)
 assert.equal(allowed(me.soloSlotShiftSec,0),true)
 assert.equal(allowed(me.soloSlotShiftSec,845),true)
 assert.ok(closest.length>10&&actions.length>10)
 assert.ok(closest.some(r=>r.at(-1)===blocking[1]))
 assert.ok(b.inferredTaxiwayUse.length)
 assert.ok(Object.keys(b.taxiwayNeighbors).length>5)
 assert.ok(Object.keys(b.limits[1].taxiwayAccess).length)
 const count=world.log.filter(r=>r[3]==='KATL'&&r[2]==='Tower'&&/^Cleared (for takeoff|to land)/.test(r[4])&&runway(r[4])).length
 assert.equal(Object.values(run.byStrip).flat().length,count)
})
test('Any shifted slot conflicting with an outside reservation is excluded across all cases',()=>{
 const occupied=world.log.filter(r=>r[2]==='Tower'&&/^Cleared (for takeoff|to land)/.test(r[4])&&runway(r[4]))
 for(const e of queue.filter(q=>q.key>=180&&q.key<=237)){
  for(const p of schedule(e,world).pairSlots){
   const same=occupied.filter(r=>r[1]!==e.ids[p.aircraft]&&r[3]+'/'+runway(r[4])===p.strip)
   for(const [a,b] of p.soloSlotShiftSec)for(const row of same){
    const delta=slot(row)-e.t-p.slotSec
    assert.ok(delta<=a-65||delta>=b+65)
   }
  }
 }
})
test('Context exposes baseline rate excess and bars shifting later reserved windows',()=>{
 const l=planning(queue[196],world).brief.limits[0]
 assert.ok(l.baselineVerticalRateViolations.some(([a,b,v])=>a<=-72&&b>=-72&&v>48))
 const prior=planning(queue[181],world).brief.limits[1]
 assert.ok(prior.noShiftBeforeSec>0)
 assert.deepEqual(prior.stopsBeforeConflict,[])
})
test('The body sent to the provider is available separately without credentials or poll payload bloat',async()=>{
 let original
 const e=queue[183]
 const a={aircraft:1,intent:'test release',effect:'release',startSec:0,delaySec:120,durationSec:0,speedKt:0,turnDeg:0,altitudeFt:0,via:[],level:false}
 const entry=await dispatch(e,world,'sensitive-test-key',async(url,init)=>{
  original=init.body
  return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results:[{index:0,reason:'test',citationIds:[],actions:[a]}]})}]}]})
 })
 assert.equal(entry.audit.why,'Runway spacing')
 assert.equal(entry.requestJSON,original)
 assert.ok(!JSON.stringify(entry).includes('requestJSON'))
 assert.ok(!original.includes('sensitive-test-key'))
 assert.ok(!original.includes('DAL1302')&&!original.includes('DAL2435'))
 assert.ok(original.includes('soloSlotShiftSec'))
 assert.equal(requestBody('../api-keys.env'),null)
 assert.equal(requestBody(-1),null)
 assert.ok(planning(e,world).brief.priorOutcomes.some(([id,,args,why])=>id===1&&args.delaySec===120&&why==='Runway spacing'))
})
import {guide} from '../guide.js'
test('Decision guide excludes known blocked delays and uses a strictly longer airborne profile',()=>{
 for(const [key,who,blocked] of [[183,1,120],[248,1,70],[250,0,120]]){
  const e=queue[key],b=planning(e,world).brief
  const choices=guide(e,world,b)[who]
  assert.ok(!allowed(choices.releaseDelaySec,blocked))
  assert.ok(!choices.stopOptions.some(opt=>allowed(opt.soloDelaySec,blocked)))
  if(key===183)assert.deepEqual(choices.releaseDelaySec,[[845,857]])
 }
 const e=queue[249]
 for(const c of guide(e,world,planning(e,world).brief)){
  assert.ok(c.startSec+c.durationSec>c.spanSec)
  assert.ok(c.horizontalOnlyWarning)
 }
})
test('A real crossing has a vertical alternative consistent with the rate and pair-only calculations',()=>{
 // A wider reservation now rules out the formerly suggested offset on case 34.
 const old=queue[34]
 assert.deepEqual(guide(old,world,planning(old,world).brief)[0].levelOffsetWithOriginalPairOnlyFt,[])
 const e=queue[666],b=planning(e,world).brief
 const g=guide(e,world,b)[0]
 assert.ok(allowed(g.levelOffsetWithOriginalPairOnlyFt,-1200))
 assert.ok(!allowed(g.levelOffsetWithOriginalPairOnlyFt,0))
})
test('Runway openings are checked again for downstream traffic and hold occupancy',()=>{
 for(const [key,i,d] of [[257,1,845],[258,1,780],[259,0,715],[260,0,650]]){
  const e=queue[key],b=planning(e,world).brief
  const g=guide(e,world,b)[i]
  assert.ok(allowed(g.releaseDelaySec,d))
  assert.ok(!allowed(g.releaseTraffic.afterTrafficSec,d))
  assert.ok(g.releaseTraffic.exampleBlocks.some(([delay,t,ref])=>delay===d&&t>0&&String(ref).startsWith('T')))
  if(key===258)assert.ok(g.stopOptions.every(opt=>!allowed(opt.afterTrafficSec||[],d)))
 }
})
test('Downstream preview allows unobstructed holds, and identifies conflicts at the stop location',async()=>{
 const {shiftedTraffic}=await import('../delays.js')
 const e={ids:[0,1],t:20},flights=[
  {id:0,hex:'A',sim:[[0,33,-85,null,5,0],[120,33.003,-85,null,5,0]]},
  {id:1,hex:'B',sim:[[0,34,-86,null,5,0],[120,34.003,-86,null,5,0]]}
 ]
 const options=()=>({releaseDelaySec:[[1,60]],stopOptions:[{startSecRange:[-20,-20],soloDelaySec:[[1,60]]}]})
 const first=options()
 shiftedTraffic(e,{flights},0,first,{release:{at:-20}})
 assert.deepEqual(first.releaseTraffic.afterTrafficSec,[[1,60]])
 flights.push({id:2,hex:'C',type:'TEST',sim:[[40,33,-85,null,5,0],[50,33,-85,null,5,0]]})
 const second=options()
 shiftedTraffic(e,{flights},0,second,{release:{at:-20}})
 assert.ok(allowed(second.releaseTraffic.afterTrafficSec,5))
 assert.ok(!allowed(second.releaseTraffic.afterTrafficSec,55))
 assert.ok(second.releaseTraffic.exampleBlocks.some(row=>row[2]==='T2'&&row[3]==='stationary'))
})
