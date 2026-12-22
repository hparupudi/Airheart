import test from 'node:test'
import assert from 'node:assert/strict'
import {motion,encounter,surfaceIndex,chooseMovement,releases} from '../scripts/terminal-surface.js'
import {schedule,groundPlanner} from '../scripts/terminal-ground.js'
import {course,distance,move} from '../public/engine.js'
const airport={p:[33,-84,50],run:[['09','27',33,-84,33,-83.96],['18','36',33.01,-83.98,32.99,-83.98],['09L','27R',33.02,-84,33.02,-83.96]],
 lines:[['B',[[33,-83.9986],[33.003,-83.9986],[33.006,-83.9986],[33.009,-83.9986]]]]}
const airports={TEST:airport}
test('Intersecting strips depend on each other for occupied intervals, including fixed traffic and crossings',()=>{
 const book=schedule(airports)
 book.book([{key:'TEST/0',kind:'fixed',start:80,end:105}])
 for(const kind of ['flight','cross']){
  const op={key:'TEST/1',kind,start:98,end:125}
  assert.equal(book.free([op]),false)
  assert.equal(book.free([{...op,key:'TEST/2'}]),true)
  assert.equal(book.free([{...op,start:115}]),true)
 }
})
test('Continuous surface check finds opposing traffic and a shared junction between samples',()=>{
 const leg=(a,b)=>motion(airport,[[10,...a,null],[40,...b,null]])[0]
 const east=leg([33,-84.001],[33,-83.999])
 assert.equal(encounter(east,leg([33,-83.999],[33,-84.001])),'Opposing ground traffic')
 assert.equal(encounter(east,leg([33.001,-84],[32.999,-84])),'Shared surface or junction')
 assert.equal(encounter(east,leg([33.001,-84.001],[33.001,-83.999])),undefined)
})
function departure(){
 const ground=groundPlanner(airports),book=schedule(airports),surface=surfaceIndex()
 const a={lat:33,lon:-84},b={lat:33,lon:-83.96},h=course(a,b),length=distance(a,b)
 const r={a,b,h,length,id:'TEST',index:0,dep:true,name:'09',wake:'Medium'}
 const pos=move(a,h,length*.64)
 const contact=t=>[t,pos.lat,pos.lon,50,125,h]
 const first=ground(r,contact(600))
 assert.ok(first.event.stand)
 const [p,q]=first.rows
 // A fixed track travels the first taxi link in the opposite direction.
 surface.book('TEST',motion(airport,[[p[0],q[1],q[2],null],[q[0],p[1],p[2],null]]))
 return latest=>{
  let choice
  for(const dt of [0,...releases(false)]){
   if(600+dt>latest)break
   choice=chooseMovement(r,contact(600+dt),ground,book,surface)
   if(choice.op)break
  }
  return choice
 }
}
test('A later departure clears an opposing mapped taxi movement',()=>{
 const plan=departure()
 assert.equal(plan(600).fail,'Opposing ground traffic')
 assert.ok(plan(900).op.event.at>600)
})
test('With no later release available, retain the fleet path and explain the blockage',()=>{
 const result=departure()(600)
 assert.ok(!result.op)
 assert.equal(result.surfaceIssue,'Opposing ground traffic')
})
