import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {geography,useAtlantaAirspace,baselineGeography} from '../public/ztl/geography.js'
import {stateAt,ledger} from '../public/ztl/transfers.js'

const {airports}=JSON.parse(gunzipSync(readFileSync(new URL('../public/ztl/region.json',import.meta.url))))
useAtlantaAirspace(airports)
const over=(id,z=1600,t=54000)=>[t,...airports[id].p.slice(0,2),z,120,0]
test('The replay locates partial tracks without treating an elevated shelf as tower airspace',()=>{
 const point=over('KATL')
 assert.deepEqual(baselineGeography({},point,airports),['ARTCC','ZTL SW'])
 assert.deepEqual(geography({},point,airports),['Tower','KATL'])
 assert.deepEqual(geography({},over('KCLT'),airports),['Tower','KCLT'])
 const shelf=z=>geography({},[54000,33.64,-84.2,z,140,0],airports)
 assert.deepEqual(shelf(4000),['TRACON','A80'])
 assert.deepEqual(shelf(12500),['TRACON','A80'])
 assert.equal(shelf(1500)[0],'ARTCC')
 assert.equal(shelf(12501)[0],'ARTCC')
 assert.equal(geography({},over('KATL',null),airports),undefined)
 assert.equal(geography({},point,airports,{windows:[]}),undefined)
})
test('Auburn tower and approach hours differ and wrap UTC midnight',()=>{
 const f={dest:['KAUO']}
 const at=(t,z=1600)=>geography(f,over('KAUO',z,t),airports)
 assert.deepEqual(at(0),['Tower','KAUO'])
 assert.deepEqual(at(10800),['TRACON','A80'])
 assert.deepEqual(at(14400),['ARTCC','ZTL SW'])
 assert.deepEqual(at(40500),['TRACON','A80'])
 assert.deepEqual(at(46799,null),['Advisory','KAUO'])
 assert.deepEqual(at(46800),['Tower','KAUO'])
 assert.deepEqual(at(46800,2500),['Tower','KAUO'])
 assert.deepEqual(at(46800,2501),['TRACON','A80'])
 assert.deepEqual(geography({dest:['KHSV']},over('KHSV',3000,26000),airports),['ARTCC','ZME'])
 assert.deepEqual(geography({dest:['KEZM']},over('KEZM',3000),airports),['ARTCC','ZJX'])
})
test('A sampled airspace links a partial approach only within an unbroken path',()=>{
 const near=[53900,32.82,-85.43,4000,150,0]
 const f={id:1,call:'TEST',sim:[near,over('KAUO')]}
 assert.deepEqual(geography(f,near,airports),['TRACON','A80'])
 const copy={...airports}
 assert.equal(stateAt(f,54000,copy).control[0],'ARTCC')
 useAtlantaAirspace(copy)
 assert.deepEqual(stateAt(f,54000,copy).control,['Tower','KAUO'])
 f.sim=[near,Object.assign(over('KAUO'),{breakBefore:true})]
 assert.equal(geography(f,near,airports)[0],'ARTCC')
 f.sim=[near,over('KAUO',18000)]
 assert.equal(geography(f,near,airports)[0],'ARTCC')
})
test('The ledger cannot request or complete a transfer before the tower opens',()=>{
 const f={id:1,call:'TEST',dest:['KAUO'],sim:[over('KAUO',1600,46700),over('KAUO',1600,46820)]}
 const events=ledger(f,airports)
 assert.equal(events.at(-1).phase,'incomplete')
 assert.ok(events.every(r=>!r.speaker))
 assert.equal(stateAt(f,46810,airports).control[1],'A80')
})
