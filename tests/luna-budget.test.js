import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {cap,charge,ledger,lock,requestBody,reserve,sendGroup} from '../scripts/luna-budget.js'
import {context,candidate} from '../public/ztl/fleet-review.js'
const items=[{menu:[[0,0,'pace',3,0,60,false]]}]
const body=requestBody(items)
function folder(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'luna-run-'))
 t.after(()=>fs.rmSync(dir,{recursive:true}))
 return dir
}
test('reserve before requests, guard cap including concurrent and restarted work',t=>{
 const dir=folder(t)
 const unlock=lock(dir)
 assert.throws(()=>lock(dir),/already running/)
 unlock()
 const book=ledger(dir,'case-list')
 const large='x'.repeat(64000),count=Math.floor(cap/reserve(large))
 for(let i=0;i<count;i++)book.start(i,large)
 assert.ok(book.used<=cap)
 assert.throws(()=>ledger(dir,'case-list').start(count,large),/cap reached/)
 assert.throws(()=>ledger(dir,'different'),/Baseline/)
 assert.throws(()=>book.start(0,large),/Uncertain/)
 assert.equal(charge(null,2000),2000)
 assert.throws(()=>reserve(large+'x'))
})
test('persist only numeric decisions, no duplicate requests on resume or after uncertain delivery',async t=>{
 const dir=folder(t),book=ledger(dir,'test')
 let calls=0
 const fake=async(_,request)=>{
  calls++
  assert.equal(book.used,reserve(request.body))
  const b=JSON.parse(request.body)
  assert.equal(b.model,'gpt-6-luna')
  assert.equal(b.store,false)
  assert.equal(b.service_tier,'default')
  assert.equal(b.text.format.strict,true)
  return {ok:true,json:async()=>({status:'completed',usage:{input_tokens:800,output_tokens:40},output:[{content:[{type:'output_text',text:'{"c0":0}'}]}]})}
 }
 const row=await sendGroup(book,0,items,null,fake)
 assert.deepEqual(row.choices,[0])
 assert.equal(book.used,264000)
 const restored=ledger(dir,'test')
 await sendGroup(restored,0,items,null,fake)
 assert.equal(calls,1)
 assert.ok(!fs.readFileSync(path.join(dir,'group-0.json'),'utf8').includes('menu'))
 await assert.rejects(sendGroup(restored,1,items,null,async()=>{throw Error()}))
 await assert.rejects(sendGroup(ledger(dir,'test'),1,items,null,fake),/Uncertain/)
 assert.equal(calls,1)
})
test('refusals and out-of-menu values fail closed',async t=>{
 const book=ledger(folder(t),'test')
 await assert.rejects(sendGroup(book,0,items,null,async()=>({ok:false,status:429,json:async()=>({})})))
 assert.equal(book.used,0)
 await assert.rejects(sendGroup(book,0,items,null,async()=>({ok:true,json:async()=>({status:'completed',usage:{input_tokens:500,output_tokens:20},output:[{content:[{type:'output_text',text:'{"c0":9}'}]}]})})))
 assert.deepEqual(book.records.get(0).choices,[null])
 assert.equal(book.used,162000)
})
test('ground samples are omitted, pacing preserves geometry and timing limits, fixed aircraft stay fixed',()=>{
 const sim=Array.from({length:8},(_,i)=>[60*i,33,-84+.04*i,1000,120,90])
 const f={id:0,hex:'a',fleet:{path:sim,delay:0},sim,route:[],coverage:{from:'ZTL'}}
 const g={id:1,hex:'b',fleet:{reason:'fixed'},sim:sim.map((p,i)=>i===0?[0,33,-84,null,20,90]:p)}
 const e={t:120,ids:[0,1]},flights=[f,g],packet=context(e,flights,true)
 assert.equal(packet.aircraft[1].states[0],null)
 assert.ok(packet.options.length>0&&packet.options.every(o=>o.aircraft===0&&o.slowPct))
 const {path}=candidate(e,packet.options[0],flights)
 assert.deepEqual(path[0],sim[0])
 assert.deepEqual(path.map(p=>p.slice(1,4)),sim.map(p=>p.slice(1,4)))
 assert.ok(path.at(-1)[0]>sim.at(-1)[0])
 assert.equal(candidate(e,{aircraft:1,slowPct:3},flights),undefined)
 f.until=420
 assert.equal(candidate(e,packet.options[0],flights),undefined)
})
