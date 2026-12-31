// Simulated wake fixtures only. Historical findings stay verified-only.
import test from 'node:test'
import assert from 'node:assert/strict'
import {wakeCategory,simulateWake} from '../public/ztl/wake-sim.js'
import {evaluate} from '../public/ztl/evaluate.js'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'

const {airports}=JSON.parse(gunzipSync(readFileSync(new URL('../public/ztl/region.json',import.meta.url))))
useAtlantaAirspace(airports)
const ifr={rule:'IFR',provenance:'inferred'}

test('CWT categories follow the pinned FAA designators',()=>{
 assert.equal(wakeCategory('A388').cwt,'A')
 assert.equal(wakeCategory('B744').cwt,'B')
 assert.equal(wakeCategory('B763').cwt,'C')
 assert.equal(wakeCategory('B752').cwt,'E')
 assert.equal(wakeCategory('B712').cwt,'F')
 assert.equal(wakeCategory('E145').cwt,'G')
 assert.equal(wakeCategory('B738').weightClass,'large')
 assert.equal(wakeCategory('A20N').cwt,'F')
 assert.equal(wakeCategory('C172').weightClass,'small')
 assert.equal(wakeCategory('C172').cwt,'I')
 assert.equal(wakeCategory('?').cwt,null)
})

function pair(over={}){
 const lead={id:0,call:'DAL1',type:'B738',lat:33.65,lon:-84.42,baro:8000,speed:250,track:180,quality:{valid:true},...over.lead}
 const follow={id:1,call:'AAL2',type:'A320',lat:33.68,lon:-84.42,baro:7800,speed:240,track:180,quality:{valid:true},...over.follow}
 return {lead,follow}
}

test('simulated wake identifies leader, path, relative altitude and table',()=>{
 const {lead,follow}=pair()
 const wake=simulateWake(lead,follow,{space:{controlling:'B'}})
 assert.equal(wake.leader.call,'DAL1')
 assert.equal(wake.follower.call,'AAL2')
 assert.equal(wake.path,'directly-behind')
 assert.match(wake.relative,/below leader/)
 assert.equal(wake.table,'TBL 5-5-1 directly behind')
 assert.equal(wake.known,true)
 assert.equal(wake.h,0)
 assert.equal(wake.simulated,true)
})

test('crossing tracks do not apply a wake table',()=>{
 const {lead,follow}=pair({follow:{track:90}})
 const wake=simulateWake(lead,follow,{space:{controlling:'A'}})
 assert.equal(wake.path,'crossing')
 assert.equal(wake.known,true)
 assert.equal(wake.applicable,false)
 assert.equal(wake.h,0)
})

test('inferred IFR pair with usable wake geometry is no longer blocked by unknown wake',()=>{
 const {lead,follow}=pair()
 const missing=evaluate({mode:'inferred',a:lead,b:follow,nm:3.2,ft:200,t:44000,ruleA:ifr,ruleB:ifr})
 assert.equal(missing.airspace.controlling,'B')
 assert.equal(missing.classification,'MODELED_SHORTFALL')
 assert.equal(missing.wake.leader.call,'DAL1')
 const noTrack=evaluate({mode:'inferred',a:{...lead,track:null},b:{...follow,track:null},nm:3.2,ft:200,t:44000,ruleA:ifr,ruleB:ifr})
 assert.equal(noTrack.classification,'MODELED_SHORTFALL')
 assert.equal(noTrack.wake.known,false)
})

test('historical evaluate ignores simulated wake',()=>{
 const {lead,follow}=pair()
 const hist=evaluate({mode:'historical',a:lead,b:follow,nm:3.2,ft:200})
 assert.equal(hist.classification,'INDETERMINATE')
 assert.equal(hist.modeled,false)
})

test('heavy leader raises the simulated wake minimum',()=>{
 const {lead,follow}=pair({lead:{type:'B744',call:'GTI1'},follow:{type:'C172',call:'N12AB',baro:7600}})
 const wake=simulateWake(lead,follow,{space:{controlling:'B'}})
 assert.equal(wake.leader.cwt,'B')
 assert.equal(wake.h,5)
 const high=simulateWake({...lead,baro:20000},{...follow,baro:19600,type:'B738'},{space:{controlling:'A'}})
 assert.equal(high.facility,'enroute')
 assert.equal(high.h,5)
})

test('abeam pairs are clear only when outside both possible wake corridors',()=>{
 const {lead,follow}=pair()
 const near=simulateWake(lead,{...follow,lat:lead.lat,lon:lead.lon+.002})
 const far=simulateWake(lead,{...follow,lat:lead.lat,lon:lead.lon+.06})
 assert.equal(near.known,false)
 assert.equal(far.known,true)
 assert.equal(far.applicable,false)
 assert.equal(far.leader,null)
})
