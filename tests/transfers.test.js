import test from 'node:test'
import assert from 'node:assert/strict'
import {ledger,replayFeeds,stateAt} from '../public/ztl/transfers.js'
import {owner} from '../public/ztl/traffic.js'
import {loadWorld} from '../dispatch.js'

const flight=(sim,id=0)=>({id,call:'TEST'+id,origin:['?'],dest:['?'],sim})
const leg=(t,y=33.9,z=37000,v=430)=>[t,y,-84.4,z,v,0]
const phases=['requested','accepted','contact','readback','checkin','acknowledged','transferred']
test('Acceptance, pilot tune-in and control commit are separate and reversible by seeking',()=>{
 const f=flight([leg(0),leg(120,34.1)]),a={}
 const [first,...rows]=ledger(f,a)
 assert.equal(first.phase,'observed')
 assert.deepEqual(rows.map(r=>r.phase),phases)
 assert.deepEqual(rows.slice(2,6).map(r=>r.speaker),['ATC','Pilot','Pilot','ATC'])
 assert.match(rows[4][4],/flight level 370/)
 assert.ok(rows.every(r=>r.transfer===rows[0].transfer))
 const t=rows[6][0]
 assert.ok(Math.abs(t-60)<.11)
 assert.equal(owner(f,t,a)[1],'ZTL NW')
 assert.equal(owner(f,t-1,a)[1],'ZTL SW')
 assert.equal(stateAt(f,t-1,a).radio[1],'ZTL NW')
 assert.equal(stateAt(f,rows[1][0],a).radio[1],'ZTL SW')
 assert.equal(owner(f,121,a),undefined)
})
test('Tower, approach and ground use the same path as assignment lookup',()=>{
 const f=flight([leg(0,33.6,11000),leg(100,33.9,1600),leg(135,33.9,null,100),leg(180,33.9,null,8)])
 f.dest=['KATL']
 const a={KATL:{tower:true,p:[33.9,-84.4,1000],app:'A80'}}
 assert.deepEqual(owner(f,0,a),['TRACON','A80'])
 assert.deepEqual(owner(f,100,a),['Tower','KATL'])
 assert.deepEqual(owner(f,180,a),['Ground','KATL'])
 assert.equal(ledger(f,a).filter(r=>r.speaker).length,8)
 const departure=flight(f.sim.slice().reverse().map(([t,...p])=>[180-t,...p]))
 departure.origin=['KATL']
 assert.deepEqual(ledger(departure,a).filter(r=>r.phase==='transferred').map(r=>r.control[0]),['Tower','TRACON'])
})
test('Stationary tracks, gaps, short crossings and unchanged ownership never invent successful handoffs',()=>{
 const a={},p=leg(100,34.1)
 p.breakBefore=true
 for(const f of [flight([leg(0),leg(30)]),flight([leg(0),p]),flight([leg(0),leg(3,34.1)]),{...flight([leg(0),leg(100,34.1)]),stationary:true}]){
  assert.ok(ledger(f,a).every(r=>!r.speaker&&r.phase!=='transferred'))
 }
})
test('A changed trajectory removes old transfers and keeps unrelated instructions',()=>{
 const f=flight([leg(0),leg(100,34.1)])
 const log=[[0,0,'ARTCC','ZTL SW','Radar contact. Continue on course.'],[50,0,'ARTCC','ZTL NW','Handoff accepted. Proceed via ABC.'],[40,0,'ARTCC','ZTL SW','Altitude change']]
 const world={flights:[f],log,airports:{}}
 assert.equal(replayFeeds(world).instructions.length,7)
 f.sim=[leg(0),leg(100)]
 const updated=replayFeeds(world).instructions
 assert.equal(updated.length,3)
 assert.equal(updated.at(-1).original,'Altitude change')
 assert.equal(log.length,3)
})
test('November 13 replay links real flight segments across both feeds, including ATN3408',()=>{
 const w=loadWorld(),{instructions,coordination}=replayFeeds(w)
 const f=w.flights.find(f=>f.call==='ATN3408')
 const swaps=coordination.filter(r=>r[1]===f.id&&r.phase==='transferred')
 assert.deepEqual(swaps.map(r=>r.control[1]),['ZTL NW','ZTL NE'])
 assert.equal(instructions.filter(r=>r[1]===f.id&&r.speaker&&r.transfer).length,8)
 const counts=new Map()
 for(const rows of [instructions,coordination]){
  let last=-1
  for(const r of rows){
   assert.ok(r[0]>=last);last=r[0]
   if(!r.transfer)continue
   const flight=w.flights[r[1]]
   assert.ok(r[0]>=flight.sim[0][0]&&r[0]<=flight.sim.at(-1)[0])
   if(r.phase==='incomplete')continue
   const list=counts.get(r.transfer)||[]
   list.push(r);counts.set(r.transfer,list)
  }
 }
 for(const rows of counts.values()){
  rows.sort((a,b)=>a[0]-b[0])
  assert.deepEqual(rows.map(r=>r.phase),phases)
  assert.equal(new Set(rows.map(r=>r[1])).size,1)
 }
 console.log(counts.size,'transfers,',instructions.filter(r=>r.speaker).length,'radio messages,',coordination.filter(r=>r.phase==='incomplete').length,'incomplete')
})

import {operations,callsign} from '../public/ztl/phraseology.js'
test('Radio format includes company callsign, runway, taxi route and pilot response',()=>{
 const f={...flight([leg(0),leg(100)]),call:'ATN3408'}
 assert.equal(callsign(f),'Air Transport 3408')
 for(const [msg,line] of [
  ['Cleared for takeoff runway 27R.','runway 27 right, cleared for takeoff'],
  ['Cleared to land runway 09L.','runway 9 left, cleared to land'],
  ['Taxi to runway 09L via A → B2. Hold short.','runway 9 left, taxi via Alfa, Bravo 2, hold short of runway 9 left'],
  ['Climb 1,200 ft for traffic ASA787.','climb and maintain flight level 382'],
  ['vector 25° right. Rejoin profile in 340 s.','turn 25 degrees right'],
  ['speed adjustment 40 kt. Rejoin profile in 310 s.','increase speed 40 knots']
 ]){
  const row=[0,0,'Tower','KATL',msg]
  const [atc,pilot]=operations(row,f)
  assert.equal(atc[4],'Air Transport 3408, '+line+'.')
  assert.equal(pilot.speaker,'Pilot')
  assert.ok(pilot[4].endsWith(', Air Transport 3408.'))
  assert.equal(row[4],msg)
 }
})
test('Missing data, advisories and rejected proposals are never read back as clearances',()=>{
 const f=flight([leg(0),leg(100)])
 for(const row of [[0,0,'Tower','KATL','Cleared to land.'],[0,0,'Ground','KATL','Taxi to runway 27R. Hold short.'],[0,0,'Advisory','KXYZ','Arrival advisory.'],Object.assign([0,0,'ARTCC','ZTL SW','Climb 1000 ft.'],{caseId:0})]){
  const result=operations(row,f)
  assert.equal(result.length,1)
  assert.ok(!result[0].speaker)
 }
})

import {history,matches,radioStatus} from '../public/ztl/flight-history.js'
test('The default log includes every handoff step even without operations or review records',()=>{
 const f=flight([leg(0),leg(120,34.1)])
 f.search=f.call
 const world={flights:[f],airports:{},log:[],fleet:{}}
 const {rows,byFlight,coordination}=history(world)
 assert.deepEqual(rows.filter(r=>r.transfer).map(r=>r.phase),phases)
 assert.deepEqual(byFlight.get(0),rows)
 assert.ok(coordination.every(r=>rows.includes(r)))
 assert.ok(rows.every(r=>matches(r,world.flights,{query:'TEST0'})))
 assert.ok(rows.every((r,i)=>!i||r[0]>=rows[i-1][0]))
 assert.deepEqual(world.log,[])
 const accepted=rows.find(r=>r.phase==='accepted')
 for(const facility of ['ZTL SW','ZTL NW'])assert.ok(matches(accepted,world.flights,{facility}))
 assert.match(radioStatus(f,59,world.airports),/Control ZTL SW · Radio ZTL NW/)
 f.sim=[leg(0),leg(3,34.1)]
 const short=history(world).rows
 assert.deepEqual(short.filter(r=>r.transfer).map(r=>r.phase),['incomplete'])
 assert.equal(owner(f,3,world.airports)[1],'ZTL SW')
})
test('Paired decisions appear for both flights with no duplicate or mutation of the source log',()=>{
 const flights=[0,1].map(i=>({...flight([leg(0),leg(30)],i),search:'TEST'+i}))
 const review={provider:'mock',decisions:[{ids:[0,1],t:10,changedId:0,status:'accepted',reason:'Test'}]}
 const log=[[2,1,'Planner','ZTL','Revised route']]
 const {rows,byFlight}=history({flights,review,log,airports:{},fleet:{}})
 const pair=rows.filter(r=>r.phase==='review')
 assert.equal(pair.length,1)
 for(const f of flights){
  assert.ok(byFlight.get(f.id).includes(pair[0]))
  assert.ok(matches(pair[0],flights,{query:f.call}))
 }
 assert.equal(byFlight.get(1).find(r=>r.phase==='operation')[4],log[0][4])
 assert.equal(log[0].phase,undefined)
})

test('A standalone legacy handoff remains visible without changing control',()=>{
 const f=flight([leg(0),leg(60)]),airports={}
 const log=[[20,0,'ARTCC','ZTL NW','Handoff accepted.']]
 const {rows,coordination}=history({flights:[f],airports,log})
 const record=rows.find(r=>r.phase==='legacy')
 assert.equal(record[4],log[0][4])
 assert.ok(coordination.includes(record))
 assert.equal(owner(f,21,airports)[1],'ZTL SW')
})
