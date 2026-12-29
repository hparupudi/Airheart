import test from 'node:test'
import assert from 'node:assert/strict'
import {evaluate} from '../public/ztl/benchmark.js'
import {review,saveReview,readReview,installReview,queue,mockProvider,noHarm,context} from '../public/ztl/fleet-review.js'
import {fleetProposal} from '../fleet-provider.js'

async function fixture(blocker=false){
 const flights=[100,100,...(blocker?[130]:[])].map((t,id)=>{
  const sim=[[t,33,-84,8000,160,90],[t+15,33,-83.987,8000,160,90]]
  return {id,hex:String(id),route:[],coverage:{from:'KLOC'},fleet:id?{reason:'fixed'}:{path:sim,delay:0},sim,times:[t,t+15,t,t+15],start:0,end:86400}
 })
 const scans={}
 for(const floor of [0,10000])scans['terminal/'+floor+'/sim']=await evaluate(flights,'sim',{},{floor:floor||-Infinity})
 return {flights,airports:{},fleet:{scans,stats:{final:{count:1}}}}
}
const args={n:1,provider:'mock',propose:mockProvider}
test('mock acceptance, persistence, offline verification and deterministic rollback',async()=>{
 const world=await fixture(),baseline=structuredClone(world)
 const run=await review(world,args)
 assert.equal(run.accepted,1)
 assert.equal(run.net,-1)
 assert.equal(run.scans['standardized/0/sim'].events.length,0)
 assert.deepEqual(world,baseline)
 const data=new Map([['controller','untouched']])
 const storage={getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)}
 saveReview(storage,run)
 assert.equal(readReview(storage,'luna'),undefined)
 assert.equal(readReview(storage,'mock','context'),undefined)
 const saved=readReview(storage,'mock')
 assert.deepEqual(Object.keys(saved[0]),['caseId','choice','status','stamp'])
 const restored=await review(world,{n:1,provider:'mock',saved,propose:()=>assert.fail()})
 installReview(world,restored)
 assert.equal(world.flights[0].sim[0][0],130)
 assert.deepEqual(world.flights[1],baseline.flights[1])
 assert.equal(world.fleet.scans['terminal/0/sim'].events.length,1)
 installReview(world,null)
 assert.deepEqual(world.flights,baseline.flights)
 assert.equal(data.get('controller'),'untouched')
 const stale=await fixture()
 stale.flights[0].fleet.delay=30
 await assert.rejects(review(stale,{...args,saved}),/Stale batch/)
 await assert.rejects(review(await fixture(true),{...args,saved}),/no longer valid/)
})
test('removing a target at the expense of a new fixed-background conflict is rejected',async()=>{
 const world=await fixture(true)
 const run=await review(world,args)
 assert.equal(run.rejected,1)
 assert.equal(run.net,0)
 assert.equal(run.changed.size,0)
 assert.equal(run.decisions[0].reason,'New conflict')
})
test('new, longer, closer and higher-tier encounters cannot hide behind fewer totals',()=>{
 const e={ids:[4,5],start:1,end:20,duration:19,minH:.8,minV:100,slant:1000,rank:1}
 for(const edit of [{ids:[4,6]},{end:21},{duration:20},{slant:999},{rank:2},{minV:50},{minH:.5}])
  assert.equal(noHarm([e],[{...e,...edit}]),false)
})
test('malformed replies, stale cases, out-of-range choices and same-tail collisions fail closed',async()=>{
 const world=await fixture()
 for(const edit of [{caseId:'old'},{choice:99},{intent:'free text'},{choice:1.5}]){
  const run=await review(world,{...args,propose:p=>({caseId:p.caseId,choice:0,...edit})})
  assert.equal(run.rejected,1)
 }
 const x=await fixture(true)
 x.flights[2].hex=x.flights[0].hex
 assert.equal((await review(x,args)).rejected,1)
})
test('bounded closest-first queue excludes fixed pairs and abstentions never change traffic',async()=>{
 const w=await fixture(true)
 const a={ids:[0,1],slant:400,rank:2},b={...a,slant:200},c={...a,ids:[1,2],slant:20}
 assert.deepEqual(queue([a,c,b],w.flights,1),[b])
 assert.throws(()=>queue([],w.flights,11))
 const run=await review(w,{...args,propose:async p=>({caseId:p.caseId,choice:-1})})
 assert.equal(run.skipped,1)
 assert.equal(run.net,0)
 w.flights[0].fleet={reason:'fixed'}
 assert.equal((await review(w,{...args,propose:()=>assert.fail()})).decisions.length,0)
})
test('provider adapter sends only simulated state and an enumerated option menu through an injected transport',async()=>{
 const w=await fixture(),packet=context(w.fleet.scans['terminal/0/sim'].events[0],w.flights)
 const reply={caseId:packet.caseId,choice:0}
 const result=await fleetProposal(null,{...packet,unused:'ignored'},async(_,request)=>{
  const body=JSON.parse(request.body)
  assert.deepEqual(JSON.parse(body.input),packet)
  assert.equal(body.store,false)
  assert.equal(body.text.format.strict,true)
  return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(reply)}]}]})}
 })
 assert.deepEqual(result,reply)
 await assert.rejects(fleetProposal(null,{...packet,options:[{aircraft:1,shiftSeconds:30}]},()=>assert.fail()),/Invalid Fleet/)
})
