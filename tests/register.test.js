import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {scope} from '../public/ztl/scope.js'
import {Ledger} from '../public/ztl/ledger.js'
import {fixture,setup} from '../public/ztl/exercise.js'
import {decideAt} from '../public/ztl/causal.js'
const {rows}=JSON.parse(readFileSync('docs/atc-requirements.json'))
test('Each engineering row has an indexed source, scope, owner, check and remaining limit',()=>{
 assert.equal(rows.length,137)
 assert.equal(new Set(rows.map(r=>r.id)).size,137)
 for(const r of rows){
  assert.equal(r.status,scope(r.id))
  assert.equal(r.page,r.records[0].page)
  assert.ok(existsSync(r.owner))
  const [file,title]=r.test.split(' • ')
  assert.ok(readFileSync(file,'utf8').includes(title))
  assert.ok(r.positive&&r.negative&&r.remaining)
 }
})
test('Unsupported scopes require review',()=>{
 for(const r of rows){
  if(['P2','P3'].includes(r.engineeringPriority))assert.equal(r.status,'unsupported')
  if(r.status!=='unsupported')continue
  const ledger=new Ledger({...fixture(),requires:[r.id]})
  ledger.batch(setup())
  assert.equal(decideAt(ledger,0).disposition,'humanReview',r.id)
  ledger.append({id:'x',type:'initiate',transferId:'h',source:'West',recipient:'East',flight:'EX1',method:'manual',expires:20,time:0})
  assert.throws(()=>ledger.append({id:'y',type:'evaluate',flight:'EX1',transferId:'h',version:1,source:'East',recipient:'West',track:'EX1',restrictionsReviewed:true,time:0}),/authority/)
 }
})
