import {surfaceIndex,motion,chooseMovement,releases} from './terminal-surface.js'
import {matchedBranches,checkedLimits} from './procedure-data.js'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {applyFleet} from '../public/ztl/fleet-view.js'
import {restoreStops} from '../public/ztl/motion.js'
import {enrich} from '../public/ztl/benchmark.js'
import {execFileSync} from 'node:child_process'
import {hold,airPlans,procedures,performance,runwayOptions,fuel} from './terminal-air.js'
import {demand} from './fleet-route.js'
import {observedSlots,schedule,groundPlanner} from './terminal-ground.js'
import {fleetScan,reservations,score} from './fleet-optimize.js'

const file=name=>new URL('../public/ztl/'+name+'.json',import.meta.url)
const read=name=>JSON.parse(gunzipSync(fs.readFileSync(file(name))))
const world=read('region'),{flights,airports,log,ring}=world
const fleet=read('fleet')
const archive=JSON.parse(fs.readFileSync(file('coverage')))
for(let i=0;i*500<flights.length;i++){
 const paths=read('paths'+i),block=flights.slice(i*500,i*500+paths.length)
 for(const [j,[real,sim]] of paths.entries())Object.assign(block[j],{real,sim})
 enrich(block,read('reports'+i),i*500).forEach(({real},j)=>block[j].observed=real)
}
restoreStops(world)
for(const f of flights)f.real=f.observed
applyFleet(flights,log,airports,ring,archive,fleet)
const [procedureFile,weather,performanceFile,cifp]=process.argv.slice(2)
assert.equal(createHash('sha256').update(fs.readFileSync(procedureFile)).digest('hex'),'43d9ab6c5225f71f5e61f754c14a9afacdaf06bfd62cfb29ebfd798bc0fb611b','Expected the October 29 FAA STARDP archive')
const source=procedures(execFileSync('unzip',['-p',procedureFile,'STARDP.txt'],{encoding:'utf8',maxBuffer:16e6}),airports)
const cifpHash=createHash('sha256').update(fs.readFileSync(cifp)).digest('hex')
assert.equal(cifpHash,'e3ff2b31a4f6ad3eda1342b83ada1ae399aae7bd8c1e67f3cacd5b288b5e141d')
const db=matchedBranches(source,execFileSync('unzip',['-p',cifp,'FAACIFP18'],{encoding:'utf8',maxBuffer:65e6}))
const {frames}=JSON.parse(fs.readFileSync(weather))
const {types}=JSON.parse(gunzipSync(fs.readFileSync(performanceFile)))
const data=n=>JSON.parse(fs.readFileSync(new URL('../public/data/'+n+'.json',import.meta.url)))
const nav=data('nasr'),models=data('models')
assert.equal(frames[0][0],1794528000)
assert.ok(frames.at(-1)[0]>=1794614400)
console.log('Procedures',db.size,db.get('SKATL')?.length,db.get('DKATL')?.length)
function* candidates(f,retry){
 const d=f.demand
 const deps=d.dep?runwayOptions(f.coverage.from,airports[f.coverage.from],f.sim[0][0],d,true,frames):[null]
 const arrs=d.arr?runwayOptions(f.coverage.to,airports[f.coverage.to],f.sim.at(-1)[0],d,false,frames):[null]
 for(const dep of deps)for(const arr of arrs)yield* airPlans(d,f.fleet,dep,arr,db,frames,ring,retry?5:2)
}
const local=[]
for(const f of flights){
 if(!f.fleet.path)continue
 const d=demand(f,f.coverage,airports,nav)
 assert.ok(d)
 if(!d.dep&&!d.arr||f.coverage.category==='rotor')continue
 f.demand=performance(f,d,types[f.type])
 local.push(f)
}
const ground=groundPlanner(airports),book=schedule(airports),surface=surfaceIndex(),index=reservations(airports)
const before=new Map(),after=new Map(),byTail=new Map()
for(const f of flights){
 index.commit(f,f.sim)
 if(!byTail.has(f.hex))byTail.set(f.hex,[])
 byTail.get(f.hex).push(f)
 if(f.fleet.reason)for(const id of new Set([f.origin[0],f.dest[0]])){
  if(airports[id]){
   book.book(observedSlots(id,airports[id],f.sim))
   surface.book(id,motion(airports[id],f.sim))
  }
 }
}
for(const sequence of byTail.values()){
 sequence.sort((a,b)=>a.times[0]-b.times[0])
 sequence.forEach((f,i)=>{before.set(f,sequence[i-1]);after.set(f,sequence[i+1])})
}
const output={version:1,base:createHash('sha256').update(fs.readFileSync(file('fleet'))).digest('hex'),
 cifpHash,procedures:'FAA STARDP + CIFP · 2026-10-29',entries:{},fallback:{},fuel:{},scans:{}}
function* sequences(c,retry){
 yield {air:c.air,delay:0}
 if(c.dep){
  for(const delay of releases(retry)){
   yield {delay,air:c.air.map(p=>[+(p[0]+delay).toFixed(3),...p.slice(1)])}
  }
 }else{
  // Absorb small delays by metering inbound traffic. Keep entry speed
  // and ramp down gradually. A hold is available for larger delays.
  for(const factor of [.035,.07,.105,...retry?[.0175,.0525,.0875,.12]:[]]){
   const air=[],t0=c.air[0][0]
   let t=t0
   for(const [i,p] of c.air.entries()){
    const v=+(p[4]*(1-factor*Math.min(1,(p[0]-t0)/120,(c.air.at(-1)[0]-p[0])/90))).toFixed(1)
    if(i){
     const q=c.air[i-1]
     t+=(p[0]-q[0])*(q[4]+p[4])/(air.at(-1)[4]+v)
    }
    air.push([+t.toFixed(3),p[1],p[2],p[3],v,p[5]])
   }
   yield {delay:0,air,meter:Math.round(t-c.air.at(-1)[0])}
  }
  for(const dir of [1,-1]){
   const h=hold(c.air,ring,dir)
   if(h)yield {delay:0,air:h.path,hold:{at:h.at,seconds:Math.round(h.seconds)}}
  }
 }
}
function select(f,retry=false){
 const earliest=before.get(f)?.sim.at(-1)[0]??0
 const latest=after.get(f)?.sim[0][0]??86399.999
 const baseline=score(index.scan(f,f.sim))
 const high=baseline[2]?score(index.scan(f,f.sim,10000)):[0,0,0]
 let best,cost=Infinity,reason='Runway or route geometry'
 let surfaceIssue,blocked=false
 for(const c of candidates(f,retry)){
  let count=0
  for(const {air,delay,meter,hold} of sequences(c,retry)){
   if(hold&&best&&!best.entry.hold)break
   if(air.at(-1)[0]>latest||air[0][0]<earliest){reason='Aircraft availability or UTC cutoff';continue}
   if(air.some((p,i)=>i&&Math.abs(p[4]-air[i-1][4])>1.5*(p[0]-air[i-1][0])+.12))continue
   const offset=air.length-c.air.length
   const limits=checkedLimits(air,c.limits.map(l=>hold&&c.air[l.at][0]>hold.at?{...l,at:l.at+offset}:l),frames)
   if(!limits){reason='Published fix constraints';continue}
   const ops=[],slots=[]
   let fail
   for(const [r,contact] of [[c.dep,air[0]],[c.arr,air.at(-1)]]){
    if(!r){ops.push(null);continue}
    const choice=chooseMovement(r,contact,ground,book,surface)
    const {op}=choice
    fail=choice.fail
    if(choice.surfaceIssue)surfaceIssue=choice.surfaceIssue
    if(!op)break
    ops.push(op);slots.push(...op.slots)
   }
   if(fail){reason=fail;continue}
   const path=[...ops[0]?.rows||[],...air,...ops[1]?.rows||[]]
   if(path[0][0]<earliest||path.at(-1)[0]>latest){reason='Aircraft availability or UTC cutoff';continue}
   const hits=score(index.scan(f,air))
   if(hits[0]>baseline[0]||hits[1]>baseline[1]||hits[2]>baseline[2]){
    blocked=true;continue
   }
   if(hits[2]){
    const upper=score(index.scan(f,air,10000))
    if(upper.slice(0,3).some((n,i)=>n>high[i])){blocked=true;continue}
   }
   const value=hits[0]*1e8+hits[1]*1e6+hits[2]*10000+hits[3]+
    (delay+(meter||0)+(hold?.seconds||0))*.5+ops.filter(o=>o&&!o.event.stand).length*100-
    (c.sid||c.star?80:0)+(air.at(-1)[0]-air[0][0])*.04
   if(value<cost&&index.scan(f,path,-Infinity,'guard').length){blocked=true;continue}
   if(value<cost){
    const events=ops.filter(Boolean).map(o=>o.event)
    best={slots,ops,entry:{limits,sidBranch:c.sidBranch,starBranch:c.starBranch,key:f.fleet.key,events,sid:c.sid,star:c.star,hold,meter,delay,path,route:c.route,wake:f.demand.wake,typeModel:f.demand.typeModel}}
    cost=value
   }
   if(!hits[2]||++count>=2)break
  }
 }
 if(!best){
  output.fallback[f.id]=blocked?'Fleet proximity screen':surfaceIssue||reason
  return
 }
 delete output.fallback[f.id]
 for(const op of best.ops)if(op)surface.book(op.event.id,op.legs)
 book.book(best.slots)
 output.entries[f.id]=best.entry
 f.sim=best.entry.path
 index.commit(f,f.sim)
}
const stamp=f=>f.demand.dep?f.sim[0][0]:f.sim.at(-1)[0]
local.sort((a,b)=>stamp(a)-stamp(b))
for(const [i,f] of local.entries()){
 select(f)
 if(i%500===0)console.log('Scheduled',i,Object.keys(output.entries).length)
}
const retry=local.filter(f=>output.fallback[f.id]).sort((a,b)=>Number([b.coverage.from,b.coverage.to].includes('KATL'))-Number([a.coverage.from,a.coverage.to].includes('KATL')))
for(const [i,f] of retry.entries()){
 select(f,true)
 if(i%250===0)console.log('Retry',i,Object.keys(output.entries).length)
}
for(const f of flights)if(f.fleet.path){
 const result=fuel(f.sim,models[f.type],types[f.type],frames)
 if(result)output.fuel[f.id]=result
}
const rows=Object.values(output.entries),events=rows.flatMap(e=>e.events)
console.log({plans:rows.length,operations:events.length,sids:rows.filter(e=>e.sid).length,stars:rows.filter(e=>e.star).length,
 taxi:events.filter(e=>e.stand).length,holds:rows.filter(e=>e.hold).length,fuel:Object.keys(output.fuel).length,
 fallback:Object.fromEntries(Object.entries(Object.groupBy(Object.values(output.fallback),v=>v)).map(([k,v])=>[k,v.length]))})
for(const floor of [0,10000]){
 const scan=await fleetScan(flights,'sim',airports,floor||-Infinity)
 const baseline=floor?fleet.stats.high:fleet.stats.final
 assert.ok(scan.events.length<=baseline.count&&scan.levels[2]<=baseline.levels[2]&&scan.levels[1]+scan.levels[2]<=baseline.levels[1]+baseline.levels[2])
 output.scans['terminal/'+floor+'/sim']=scan
 console.log(floor,scan.events.length,scan.levels)
}
const tmp=new URL('schedule.json.tmp',file('schedule'))
fs.writeFileSync(tmp,gzipSync(JSON.stringify(output)))
fs.renameSync(tmp,file('schedule'))
