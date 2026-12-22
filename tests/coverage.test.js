import test from 'node:test'
import assert from 'node:assert/strict'
import {category,coverage,crosses,defaults,matches,segmentKey} from '../public/ztl/coverage.js'
import {mapBearing} from '../public/ztl/motion.js'
import {displaySample} from '../public/ztl/sample.js'

const world={ring:[[33,-85],[34,-85],[34,-84],[33,-84]],airports:{
 AAA:{p:[33.5,-84.6,900]},BBB:{p:[33.5,-84.4,1000]}
}}
const airport=[0,33.5,-84.6,null,0,0],arrival=[200,33.5,-84.4,null,0,0]
const enter=[0,33.5,-84.99,12000,300,90],exit=[600,33.5,-84.01,12000,300,90]
function flight(start,end){
 const real=Array.from({length:11},(_,i)=>[end[0]*i/10,33.5,start[2]+(end[2]-start[2])*i/10,12000,300,90])
 real[0]=start;real[10]=end
 return {hex:'ac1234',type:'C172',call:'N111',origin:['AAA'],dest:['BBB'],times:[0,end[0]],real,sim:structuredClone(real)}
}
const check=(f,flag)=>coverage(f,world,{boundary:{[segmentKey(f)]:flag},military:new Set()})

test('boundary evidence requires plausible adjacent reports outside the region',()=>{
 const outside=q=>q[2]<-85
 assert.ok(crosses(enter,[-10,33.5,-85.01,12000],outside))
 for(const q of [null,[-110,33.5,-85.01,12000],[-1,33.5,-86,12000],[-10,33.5,-85.01,'ground'],[-1,33.5,-84.991,12000]])
  assert.equal(crosses(enter,q,outside),false)
})
test('both sides need supported endpoints, even when leg metadata is known',()=>{
 assert.equal(check(flight(enter,exit),'both').label,'Overflight')
 assert.equal(check(flight(airport,exit),'exit').label,'Departure')
 const arrive=flight(enter,[600,...arrival.slice(1)])
 assert.equal(check(arrive,'enter').label,'Arrival')
 assert.equal(check(flight(airport,arrival)).label,'Internal')
 assert.equal(check(arrive).complete,false)
 arrive.sim[0][2]=-84.8
 assert.equal(check(arrive,'enter').complete,false)
 const broken=flight(airport,arrival)
 broken.sim[5][2]=-84.9
 assert.equal(check(broken).label,'Discontinuous')
 broken.stationary=true
 assert.equal(check(broken).complete,false)
})
test('low airport estimate needs local altitude and climb evidence on this segment',()=>{
 const f=flight([0,33.5,-84.6,1100,100,90],arrival)
 f.origin[1]='low altitude estimate'
 assert.ok(check(f).complete)
 for(const r of f.real.slice(1,-1))r[3]=1100
 assert.equal(check(f).complete,false)
})
test('group precedence, defaults and unfiltered review preserve original tracks',()=>{
 const f=flight(airport,arrival),military=new Set(),settings=defaults()
 assert.equal(category(f,military),'light')
 assert.ok(matches(check(f),settings))
 f.dest=f.origin
 assert.equal(category(f,military),'local')
 military.add(f.hex)
 assert.equal(category(f,military),'military')
 assert.equal(matches(check(f),settings),false)
 assert.ok(matches(check(f),{scope:'all',groups:['local']}))
 assert.equal(matches(check(f),{scope:'partial',groups:['local']}),true)
})
test('symbol follows motion when track is missing, without editing telemetry',()=>{
 const path=[[0,33,-85,2000,100,0],[10,33,-84.99,2000,100,0]]
 const r=displaySample(path,5)
 assert.equal(mapBearing(path,r,displaySample),90)
 assert.equal(r[5],0)
 assert.equal(mapBearing(path,airport,displaySample),0)
})
