import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {minima,geometry,cohort,evaluate,enrich,FT} from '../public/ztl/benchmark.js'
import {displayPath,restoreStops} from '../public/ztl/motion.js'
import {displaySample} from '../public/ztl/sample.js'
import {trialBank,score} from '../public/ztl/trial.js'
import {install} from '../public/ztl/hybrid.js'
import {measure} from '../public/ztl/comparison.js'

test('Terminal proxy, radar and RVSM scenarios use explicit boundaries',()=>{
 assert.equal(minima(15000,16000,true).h,3)
 assert.equal(minima(15000,16000,false).h,5)
 assert.equal(minima(15000,16000,true,'wide').h,5)
 assert.equal(minima(41000,40000,false).v,1000)
 assert.equal(minima(41001,41000,false).v,2000)
 assert.equal(minima(30000,29000,false,'nonrvsm').v,2000)
 assert.equal(minima(30000,28999,false,'nonrvsm').v,1000)
 assert.equal(minima(60000,59000,false).h,10)
})
test('Continuous CPA detects sub-second crossings and distinguishes independent minima',()=>{
 const q=geometry(-6,0,400,1.2,0,0,0,10,5,1000)
 assert.equal(q.rank,2);assert.equal(q.t,5);assert.equal(q.slant,400)
 assert.equal(geometry(0,0,500,0,0,0,0,1,5,1000).rank,0)
 assert.equal(geometry(0,0,0,0,0,0,0,1,5,1000).rank,2)
 assert.equal(geometry(0,0,0,0,0,0,0,1,5,1000).slant,0)
 assert.equal(geometry(.5,0,200,0,0,0,0,1,5,1000).rank,1)
 const r=geometry(0,0,900,.4,0,-90,0,10,5,1000)
 assert.equal(r.minH,0);assert.equal(r.minV,0);assert.equal(r.th,0);assert.equal(r.tv,10)
 assert.ok(r.slant>500&&r.slant<900)
 assert.equal(geometry(0,0,3000,1,0,-300,0,10,5,1000),undefined)
 assert.equal(geometry(5,0,0,0,0,0,0,1,5,1000),undefined)
 assert.equal(geometry(400/FT,0,400,0,0,0,0,1,5,1000).rank,1)
})
test('Only matched starts, common time windows, different addresses and airborne legs count',async()=>{
 const track=(id,hex)=>({id,hex,real:[[1,33,-84,11000,150,0],[10,33,-84,11000,150,0]],sim:[[1,33,-84,11000,150,0],[9,33,-84,11000,150,0]]})
 const f=track(0,'A'),g=track(1,'B'),h=track(2,'C')
 h.sim[0][4]++
 const m=cohort([f,g,h])
 assert.equal(m.length,2);assert.equal(m[0].end,9)
 assert.equal(cohort([{...f,benchmarkEnd:7}])[0].end,7)
 assert.equal((await evaluate(m,'real',{})).events[0].duration,8)
 assert.equal((await evaluate(m,'sim',{},{floor:12000})).seconds,0)
 m[1].hex='A'
 assert.equal((await evaluate(m,'sim',{})).events.length,0)
})
test('Paired trials fork immutable starting traffic and refuse unverified changes',async()=>{
 const flights=['a','b'].map((hex,id)=>({hex,id,sim:[[0,33,-84,11000,150,0],[200,33,-84,11000,150,0]],times:[0,200,0,200]}))
 const e={ids:[0,1],key:0,t:90,end:100,type:'air',kind:'ARTCC',site:'ZTL SW'}
 const world={flights,log:[],airports:{},ring:[]}
 const bank=trialBank(world,[e])
 bank.remember({audit:{model:'test',key:0,actions:[{effect:'profile'}]}})
 const left=bank.branch(bank.trials[0]),right=bank.branch(bank.trials[0])
 left.flights[0].times[3]=100
 assert.equal(right.flights[0].times[3],200)
 const refused=await score(e,left,[{effect:'unsupported',aircraft:0}])
 assert.equal(refused.accepted,false)
 assert.equal(refused.alerts,(await score(e,right,[])).alerts)
 assert.equal(world.log.length,0)
})
test('Every packaged report survives playback and the full day can be rescored',async()=>{
 const file=n=>readFileSync(new URL('../public/ztl/'+n+'.json',import.meta.url))
 const read=n=>JSON.parse(gunzipSync(file(n)))
 const w=read('region'),m=JSON.parse(file('cadence'))
 let count=0
 for(let i=0;i*500<w.flights.length;i++){
  const paths=read('paths'+i),extra=read('reports'+i)
  const block=w.flights.slice(500*i,500*i+paths.length)
  paths.forEach(([real,sim],j)=>Object.assign(block[j],{real,sim}))
  for(const f of enrich(block,extra,500*i)){
   w.flights[f.id].observed=f.real
   count+=f.real.length
   const visible=displayPath(f.real,true)
   for(let i=0;i<f.real.length;i++){
    const a=f.real[i],b=visible[i]
    if(i)assert.ok(f.real[i-1][0]<a[0])
    assert.ok(a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2])
   }
   const p=f.real[Math.floor(f.real.length/2)]
   assert.deepEqual(displaySample(visible,p[0]).slice(0,3),p.slice(0,3))
  }
 }
 assert.equal(count,m.points);assert.equal(count,3098826)
 assert.equal(Object.values(m.markers).flat().length,m.duplicates+m.missing)
 restoreStops(w)
 for(const f of w.flights)f.real=f.observed
 install(w,JSON.parse(file('hybrid')))
 const a=cohort(w.flights)
 assert.equal(a.length,13251)
 const r=await evaluate(a,'real',w.airports)
 assert.deepEqual(r.levels,[7167,1023,11])
 const s=await measure(w.flights,w.log,'real',()=>{})
 assert.equal(s.counts.air,644)
})
