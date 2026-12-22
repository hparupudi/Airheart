import test from 'node:test'
import assert from 'node:assert/strict'
import {matchedBranches,applies,fit,checkedLimits,restriction} from '../scripts/procedure-data.js'

test('Airport, runway family, route order and branch are required together',()=>{
 const rows=[
  'SUSAP KATLK7EOZZZI25      010OZZZIK7PC0E       IF                                             18000                        262602512',
  'SUSAP KATLK7EOZZZI25      020HAARYK7PC0EE      TF                                                                          262612512',
  'SUSAP KATLK7EOZZZI26RW27R 010HAARYK7PC0E       IF                                             18000                        263012512',
  'SUSAP KATLK7EOZZZI26RW27R 020CALLAK7PC0E       TF                                   09000                                  263022512',
  'SUSAP KATLK7EOZZZI26RW27R 030POSEYK7PC0E       TF                                 + 08000                                  263032512']
 const paths=['OZZZI HAARY CALLA POSEY','OZZZI HAARY POSEY CALLA'].map(names=>({code:'OZZZI.OZZZI2',fixes:names.split(' ').map(name=>({name}))}))
 const db=matchedBranches(new Map([['SKATL',paths],['SKCLT',paths]]),rows.join('\n'))
 assert.equal(db.size,1)
 assert.equal(db.get('SKATL').length,1)
 const [p]=db.get('SKATL')
 assert.deepEqual(p.fixes.at(-2).limit,{min:9000,max:9000})
 assert.deepEqual(p.fixes.at(-1).limit,{min:8000})
 assert.ok(applies(p.runway,'27R')&&!applies(p.runway,'27L'))
 assert.ok(applies('RW27B','27L')&&!applies('RW27B','27C'))
 assert.ok(!applies('RW08B','27L'))
})
test('A constrained fix can be met only within the climb and descent envelope',()=>{
 const path=[[0,33,-84,10000],[100,33,-84,7500],[200,33,-84,5000]]
 const d={up:40,down:40,ceiling:30000}
 assert.ok(fit(path,[{at:1,min:8200,max:8200}],d))
 assert.equal(path[1][3],8200)
 assert.ok(!fit(path,[{at:1,min:9500}],d))
})
test('A published maximum is checked again at the final time against wind-adjusted speed',()=>{
 const row='SUSAP KATLK7EJJEDI44EEWOK 040CHWEEK7PC0E       TF                                 + 11000          250                     261262512'
 const rule=restriction(row)
 assert.deepEqual(rule,{min:11000,kt:250})
 const grid=Array(63*31).fill(0),frames=[0,86400].map(t=>[1794528000+t,[[grid,grid,grid]]])
 const check=(z,s)=>checkedLimits([[120,33,-84,z,s,0]],[{...rule,at:0}],frames)
 assert.ok(check(11500,240))
 assert.ok(!check(11000,251))
 assert.ok(!check(10900,210))
})
