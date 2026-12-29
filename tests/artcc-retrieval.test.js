import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {centerContext,centerSearch,centerSource} from '../artcc-retrieval.js'
import {retrieve,source} from '../retrieval.js'
import {fleetProposal} from '../fleet-provider.js'
import {requestBody} from '../scripts/luna-budget.js'

const aircraft=[90,180].map((track,j)=>({fixed:false,states:[0,60,120,180,240].map(t=>[t,34,-84,30000+t*j*15,420,track])}))
const item={aircraft,limits:[5,1000],menu:[[0,0,'pace',1,0,40,true]]}
test('Center index holds only reviewed clauses and date-matched sources',()=>{
 const rows=JSON.parse(gunzipSync(readFileSync('manuals/artcc.json.gz')))
 assert.equal(new Set(rows.map(p=>p.id)).size,rows.length)
 for(const p of rows){
  assert.ok(['BB','CC','EE','FF','802','803'].includes(p.document))
  assert.doesNotMatch(p.text,/TERMINAL[.:]|MEARTS|parallel runway|taxiway|training course/i)
  assert.match(source(p.id).url,/^https:\/\/www\.faa\.gov\/.*#page=\d+$/)
  assert.ok(p.endPage>=p.page&&p.text.length>=50)
 }
 assert.equal(centerSource('TRN-193-1'),null)
 assert.deepEqual(centerSearch('5-5-4a'),[])
 assert.equal(centerSearch('5-5-4d2')[0].topic,'eram')
 assert.equal(centerSearch('5-5-4d3')[0].topic,'reduced')
 assert.equal(centerSearch('5-4-5b')[0].topic,'handoff')
 assert.equal(centerSearch('5-5-4g1',8,'2026-12-24')[0].topic,'wake')
 assert.equal(centerSearch('EDST outages')[0].topic,'outage')
 assert.deepEqual(centerSearch('3-7-2'),[])
 assert.deepEqual(centerSearch('7110.803',8,'2026-10-27'),[])
 assert.equal(centerSearch('7110.803',8,'2026-10-28')[0].endPage,2)
 assert.deepEqual(centerSearch('7110.803',8,'2026-12-24'),[])
 assert.deepEqual(retrieve('ARTCC',{date:'2027-06-10'}),[])
 for(const [date,ed,fac] of [['2026-11-13','BB','EE'],['2026-12-24','CC','FF']]){
  const hits=retrieve('ARTCC',{date,scenario:'reduced'})
  assert.ok(hits.some(p=>p.id==='ZTL-'+ed+'-reduced'&&/Facility directives/.test(p.excerpt)&&/target symbol/.test(p.excerpt)))
  assert.ok(hits.some(p=>p.id==='ZTL-'+fac+'-directive'))
  assert.ok(hits.every(p=>[ed,fac].includes(source(p.id).document)))
 }
})
test('Vertical trend, track geometry, risk, equipment uncertainty and relevant clauses reach fleet input',()=>{
 const artcc=centerContext(item,{compact:true})
 assert.equal(artcc.facts.geometry,'crossing tracks')
 assert.equal(artcc.facts.levelChange,true)
 assert.ok(artcc.facts.missing.includes('RVSM status'))
 for(const k of ['eram','vacating','speed','consent','edst'])assert.ok(artcc.passages.some(p=>p.id.endsWith('-'+k)))
 const input=JSON.parse(JSON.parse(requestBody([{...item,artcc},{...item,artcc},item])).input)
 assert.deepEqual(input.c0.artcc.ids,input.c1.artcc.ids)
 assert.equal(Object.keys(input.library).length,input.c0.artcc.ids.length)
 assert.equal(input.c2.artcc,undefined)
 assert.ok(!input.library['ATC-BB-326-4'])
})
test('The interactive endpoint ignores caller-supplied passages and keeps numeric responses',async()=>{
 const packet={caseId:'fleet-ztl-20261113-v1-1-2-120000',utcSeconds:120,slantFt:700,limits:item.limits,aircraft,
  options:[{aircraft:0,offsetFt:-1000}],artcc:true,passages:['INJECTED']}
 const reply={caseId:packet.caseId,choice:-1}
 assert.deepEqual(await fleetProposal(null,packet,async(_,init)=>{
  const body=JSON.parse(init.body)
  assert.doesNotMatch(body.input,/INJECTED/)
  assert.ok(JSON.parse(body.input).artcc.passages.some(p=>p.id==='ZTL-BB-eram'))
  return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(reply)}]}]})
 }),reply)
})
