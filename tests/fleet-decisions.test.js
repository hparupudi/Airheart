import test from 'node:test'
import assert from 'node:assert/strict'
import {decisionRows,matchDecisions,describeDecision} from '../public/ztl/fleet-decisions.js'

const flights=['ONE','TWO','THREE'].map((call,i)=>({call,search:call+' HEX'+i}))
const run={decisions:[
 {ids:[0,1],t:55,status:'rejected',reason:'Target remains'},
 {ids:[1,0],t:12.75,status:'accepted',reason:'Pace −3%',changedId:0},
 {ids:[1,2],t:34,status:'skipped',reason:'Abstained'}
]}

test('Fleet timeline uses precise encounter UTC and leads with the changed aircraft',()=>{
 const rows=decisionRows(run)
 assert.deepEqual(rows.map(r=>r.at),[12.75,34,55])
 assert.equal(run.decisions[0].t,55)
 assert.deepEqual(run.decisions[1].ids,[1,0])
 const applied=rows.filter(r=>r.result==='applied')
 assert.deepEqual(applied.map(r=>[r.id,r.other]),[[0,1]])
 assert.equal(describeDecision(applied[0],flights,'luna'),'Luna · Applied · ONE / TWO · Pace −3%')
 assert.match(describeDecision(applied[0],flights,'mock'),/^Mock · Applied/)
 assert.deepEqual(decisionRows(null),[])
})

test('Fleet outcomes combine with callsign and hex search on either participant',()=>{
 const rows=decisionRows(run)
 const find=(result,query)=>matchDecisions(rows,flights,result,query).map(r=>r.at)
 assert.deepEqual(find('applied',' two '),[12.75])
 assert.deepEqual(find('rejected','hex1'),[55])
 assert.deepEqual(find('skipped','three'),[34])
 assert.deepEqual(find('applied','three'),[])
 assert.deepEqual(find('all','two'),[12.75,34,55])
})
