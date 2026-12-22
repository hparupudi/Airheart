import test from 'node:test'
import assert from 'node:assert/strict'
import {groups,endpoint,position,legDisplay,bridge} from '../public/ztl/legs.js'
const ring=[[32,-85],[35,-85],[35,-82],[32,-82]]
const field={p:[33,-84,1000],run:[['09','27',33,-84.01,33,-83.99]]}
const world={ring,airports:{KLOC:field}}
function part(id,leg,real,hex='a'){
 return {id,leg,hex,call:'SAME',origin:['?'],dest:['KLOC'],route:[],real,
  sim:real.map(([t,...r])=>[t+id*10,...r]),times:[real[0][0],real.at(-1)[0]]}
}
const a=part(0,'4',[[1000,33,-84.2,2500,100,90],[1010,33,-84.19,2400,100,90]])
const b=part(1,'4',[[1167,33,-84.1,2100,100,90],[1200,33,-84.08,1900,100,90]])
test('same callsign and airport pair stay distinct by aircraft and estimated leg',()=>{
 assert.deepEqual(groups([b,{...a,id:2,leg:'5'},a,{...a,id:3,hex:'b'}]).map(g=>g.map(f=>f.id)),[[0,1],[2],[3]])
})
test('display joins a supported gap on each side’s own clock without changing samples',()=>{
 const flights=[b,a],copy=structuredClone(flights)
 const {legs}=legDisplay({...world,flights},{'a/4':[{id:0},{id:1}]})
 assert.equal(legs.length,1)
 assert.equal(position(legs[0],'real',1100).estimate,'reporting gap')
 assert.equal(position(legs[0],'real',1100,false),undefined)
 assert.equal(position(legs[0],'sim',1170).estimate,'reporting gap')
 assert.equal(position(legs[0],'real',1170).estimate,undefined)
 assert.deepEqual(flights,copy)
})
test('unreliable motion, altitude, surface and long gaps stay open',()=>{
 for(const p of [[1167,33,-84.1,2100,100,270],[1167,33,-84.1,null,100,90],[1167,33,-84.1,18000,100,90],[1900,33,-84.1,1900,100,90]])
  assert.equal(bridge(a.real.at(-1),p,ring),false)
})
test('outside witness prevents a shortcut even between plausible in-region endpoints',()=>{
 const outside=[1080,33,-85.1,2400,100,90]
 const {legs:[leg]}=legDisplay({...world,flights:[a,b]},{'a/4':[{id:0,after:outside},{id:1,before:outside}]})
 for(const key of ['real','sim']){
  assert.equal(position(leg,key,1100),undefined)
  assert.deepEqual(leg.side[key].notes,['ZTL exit / re-entry'])
 }
})
test('approach-only uses the supported runway, never ground or the nearest unrelated airport',()=>{
 const r=endpoint(b.real,false,b,world,null,true)
 assert.equal(r.label,'approach only')
 assert.equal(r.path[1][2],-84.01)
 assert.equal(r.path[1][3],1000)
 assert.equal(endpoint(b.real,false,{...b,dest:['?']},world,null,true).label,'incomplete')
 assert.equal(endpoint([[1200,33,-84,null,5,0]],false,b,world,null,true).label,'ground observed')
})
test('crossings stop at the polygon and estimates never extend beyond the day',()=>{
 const path=[[800,33,-84.99,10000,300,90],[850,33,-84.9,10000,300,90]]
 const r=endpoint(path,true,a,world,null,false)
 assert.equal(r.label,'boundary crossing')
 assert.equal(r.path[0][2],-85)
 for(const start of [true,false]){
  const p=[start?2:86398,33,-84.5,23000,400,90]
  assert.deepEqual(endpoint([p],start,a,world,null,true),{label:'cut off by replay'})
 }
})
