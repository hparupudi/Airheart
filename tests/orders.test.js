import test from 'node:test'
import assert from 'node:assert/strict'
import {search,retrieve,source} from '../retrieval.js'
import {decide} from '../controllers.js'
import {resolution} from '../resolution.js'
import {profile} from '../public/ztl/profiles.js'
import {applyEntry} from '../public/ztl/hybrid.js'

const refs={minimumFuel:'2-1-8',sensitive:'2-1-31',handoff:'5-4-5',receiving:'5-4-6',pointOut:'5-4-7',emergency:'10-2',automation:'13-1',relief:'A',weatherDeviation:'B'}
for(const [scenario,ref] of Object.entries(refs)){
 test('Direct order search and dated model packet for '+ref,async()=>{
  const q=ref.length===1?'Appendix '+ref:ref
  for(const [date,edition] of [['2026-11-13','BB'],['2026-12-24','CC']]){
   const [hit]=search(q+' misleading runway taxi training',1,{date})
   assert.ok([hit.section,hit.group].includes(ref))
   assert.equal(hit.edition,edition)
   const c={index:0,date,scenario,event:'air',failed:['taxi']}
   c.passages=retrieve('ARTCC',c)
   const [answer]=await decide('mock',{kind:'ARTCC',facility:'ZTL',cases:[c]},async(url,init)=>{
    const body=JSON.parse(init.body),p=JSON.parse(body.input)[0].passages[0]
    const record=source(p.id)
    assert.ok([record.group,record.section].includes(ref))
    assert.equal(p.paragraph,record.clause)
    assert.ok(p.excerpt.length>50)
    assert.match(p.order,new RegExp(edition))
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results:[{index:0,actions:[],reason:'missing',disposition:'humanReview',citationIds:[]}]})}]}]})
   })
   assert.equal(answer.disposition,'humanReview')
  }
 })
}
test('Edition boundaries, dated notices and archived IDs',()=>{
 const p=search('2-1-31 Blue Lightning')[0]
 assert.equal(p.page,71);assert.equal(p.section,'2-1-31')
 assert.equal(source('ATC-71-1').page,71)
 assert.equal(profile().notices.length,7)
 assert.deepEqual(search('handoff',1,{date:'2026-07-08'}),[])
 assert.deepEqual(search('handoff',1,{date:'2027-06-10'}),[])
})
test('Abstention, coordination and review cannot mutate trajectories even on cache replay',()=>{
 for(const disposition of ['abstain','coordinationRequired','humanReview']){
  const row=[1,0];row.caseId=0
  const w={flights:[{sim:[]}],log:[row]},e={ids:[0,1],key:0}
  const entry=resolution(e,{disposition,actions:[]},w)
  assert.throws(()=>applyEntry({...entry,plans:[{}]},w))
  applyEntry(JSON.parse(JSON.stringify(entry)),w)
  assert.deepEqual(w.flights[0].sim,[])
  assert.equal(row.audit.disposition,disposition)
 }
})
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
test('Pinned order structure, quote heading, mixed candidates, continuations, tables and corrections',()=>{
 const d=JSON.parse(readFileSync('docs/order-diff.json'))
 const all=JSON.parse(gunzipSync(readFileSync('manuals/orders.json.gz')))
 for(const edition of ['BB','CC']){
  const index=d[edition],rows=all.filter(p=>p.edition===edition)
  assert.equal(Object.keys(index.sections).length,96)
  assert.equal(Object.keys(index.headings).length,edition==='BB'?688:691)
  assert.deepEqual(index.duplicates,[])
  assert.equal(new Set(rows.map(p=>p.id)).size,rows.length)
  assert.match(index.headings['2-1-31'],/BLUE LIGHTNING/)
  assert.ok(rows.some(p=>p.text.includes('TBL 3-8-1')))
  for(const [page,section] of index.mixed){
   assert.ok(rows.some(p=>p.section===section&&p.page===page&&/(?:TBL|paragraph) \d+-\d+-\d+\./i.test(p.text)))
  }
  assert.ok(new Set(rows.filter(p=>p.section==='5-4-5').map(p=>p.page)).size>=2)
  for(const [id] of Object.entries(index.headings)){
   assert.equal(rows.filter(p=>p.section===id&&p.text.startsWith(id+'. ')&&/^[“"A-Z0-9]/.test(p.text.slice(id.length+2))).length,1,id)
  }
 }
 assert.deepEqual(d.correctionPages,[3,20,567,568,569,570,571])
 assert.deepEqual(profile('2026-12-24').notices.map(n=>n.id),['807','808'])
})
