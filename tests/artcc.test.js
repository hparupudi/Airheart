import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {ARTCC_HANDOFF_FT,artccManaged,artccWindows,clipPath,clipInterval,outsideIntervals,clipArtccDisplay,inWindows,resolved,enroutePair,enrouteRow} from '../public/ztl/artcc.js'

const {airports}=JSON.parse(gunzipSync(readFileSync(new URL('../public/ztl/region.json',import.meta.url))))
useAtlantaAirspace(airports)

const cruise=(t,z,y=34.3,x=-84.05)=>[t,y,x,z,420,90]
const flight=path=>({id:1,call:'TEST1',origin:['KATL'],dest:['KCLT'],sim:path,real:path})

test('ZTL ARTCC owns cruise above the 16,000 ft handoff and not a KATL tower sample',()=>{
 assert.equal(ARTCC_HANDOFF_FT,16000)
 assert.equal(artccManaged(flight([]),cruise(54000,18000),airports),true)
 assert.equal(artccManaged(flight([]),[54000,...airports.KATL.p.slice(0,2),1600,140,0],airports),false)
 assert.equal(artccManaged(flight([]),cruise(54000,null),airports),false)
})

test('Enter and exit interpolate the 16,000 ft handoff on climb and descent',()=>{
 const path=[
  cruise(1000,12000),
  cruise(1100,20000),
  cruise(1400,22000),
  cruise(1500,12000)
 ]
 const f=flight(path)
 const [window]=artccWindows(f,path,airports)
 assert.ok(window)
 assert.ok(window.enter>1000&&window.enter<1100)
 assert.ok(Math.abs(window.enterAlt-16000)<1)
 assert.ok(window.exit>1400&&window.exit<1500)
 assert.ok(Math.abs(window.exitAlt-16000)<1)
 const clipped=clipPath(path,[window])
 assert.ok(clipped[0][3]>=15999)
 assert.ok(clipped.at(-1)[3]<=16001)
 assert.equal(clipped.some(p=>p[3]<15000),false)
})

test('A flight that never reaches ARTCC has no displayed window',()=>{
 const path=[cruise(2000,4000),cruise(2300,5000),cruise(2600,3500)]
 assert.deepEqual(artccWindows(flight(path),path,airports),[])
 assert.deepEqual(clipPath(path,[]),[])
 assert.deepEqual(outsideIntervals(path,[]),[[2000,2600]])
})

test('Non-ARTCC phases remain as complementary path intervals',()=>{
 const path=[
  cruise(1000,12000),
  cruise(1100,20000),
  cruise(1400,22000),
  cruise(1500,12000)
 ]
 const windows=artccWindows(flight(path),path,airports)
 const outside=outsideIntervals(path,windows)
 assert.equal(outside.length,2)
 assert.equal(outside[0][0],1000)
 assert.ok(Math.abs(outside[0][1]-windows[0].enter)<1e-6)
 assert.ok(Math.abs(outside[1][0]-windows[0].exit)<1e-6)
 assert.equal(outside[1][1],1500)
 const climb=clipInterval(path,...outside[0])
 assert.ok(climb[0][3]<16000)
 assert.ok(Math.abs(climb.at(-1)[3]-16000)<1)
})

test('Display keeps ARTCC spans solid and marks the remaining phases outside',()=>{
 const path=[
  cruise(1000,12000),
  cruise(1100,20000),
  cruise(1400,22000),
  cruise(1500,12000)
 ]
 const f=flight(path)
 const world={
  flights:[f],
  airports,
  display:{legs:[{parts:[f],side:{
   real:{spans:[{path,id:0}],notes:[],ends:[]},
   sim:{spans:[{path,id:0}],notes:[],ends:[]}
  }}]}
 }
 clipArtccDisplay(world)
 const spans=world.display.legs[0].side.sim.spans
 assert.ok(spans.some(s=>s.artcc&&!s.outside))
 assert.ok(spans.some(s=>s.outside&&!s.artcc))
 const window=f.artcc.sim[0]
 assert.ok(world.display.buckets[Math.floor((window.enter+window.exit)/2/60)].includes(world.display.legs[0]))
 assert.equal(world.display.buckets[Math.floor(1000/60)].includes(world.display.legs[0]),false)
})

test('Conflicts and resolution rates use both aircraft in the ARTCC window',()=>{
 const a={artcc:{sim:[{enter:100,exit:200,enterAlt:18000,exitAlt:18000}]}}
 const b={artcc:{sim:[{enter:150,exit:250,enterAlt:19000,exitAlt:17000}]}}
 const c={artcc:{sim:[{enter:10,exit:40,enterAlt:8000,exitAlt:7000}]}}
 assert.equal(inWindows(a.artcc.sim,160),true)
 assert.equal(enroutePair({ids:[0,1],t:160},[a,b],'sim'),true)
 assert.equal(enroutePair({ids:[0,2],t:160},[a,b,c],'sim'),false)
 assert.equal(enrouteRow([160,0,'ARTCC','ZTL SW','Cruise'],[a],'sim'),true)
 assert.equal(enrouteRow([20,0,'Tower','KATL','Cleared to land'],[a],'sim'),false)
 assert.equal(enrouteRow([160,0,'TRACON','A80','Descend via the STAR'],[a],'sim'),false)
 assert.equal(enrouteRow(Object.assign([160,0,'TRACON','A80','Contact Atlanta Center'],{other:['ARTCC','ZTL SW']}),[a],'sim'),true)
 assert.equal(resolved(2310,101).toFixed(1),'95.6')
 assert.equal(resolved(101,76).toFixed(1),'24.8')
 assert.equal(resolved(null,76),null)
})
