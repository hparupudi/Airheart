import test from 'node:test'
import assert from 'node:assert/strict'
import {displaySample} from '../public/ztl/sample.js'
test('Smooth display passes through uneven fixes and cannot drift while stopped',()=>{
 const path=[[0,33,-84,null,0,355],[4,33,-84,null,0,355],[7,33.01,-84,null,14,5],[30,33.02,-84.01,2000,95,10]]
 for(const p of path)assert.deepEqual(displaySample(path,p[0]),p)
 for(let t=0;t<4;t+=.13)assert.deepEqual(displaySample(path,t).slice(1,3),[33,-84])
 for(let t=4;t<7;t+=.1){
  const p=displaySample(path,t)
  assert.ok(p[1]>=33&&p[1]<=33.01&&p[2]===-84)
  assert.ok(p[5]>=355||p[5]<=5)
 }
 const v=t=>displaySample(path,t)[1],h=.00001
 assert.ok(Math.abs((v(7+h)-v(7))/h-(v(7)-v(7-h))/h)<1e-6)
 assert.equal(displaySample(path,-1),undefined)
 assert.equal(displaySample(path,31),undefined)
})
import {defaultSpeed,speedLimits,validSpeed,horizon,advanceClock} from '../public/ztl/pace.js'
test('Variable replay speed respects the earliest pending change, including after a seek',()=>{
 const cases=[{type:'air',ids:[0,2],t:710},{type:'surface',ids:[0,1]},{type:'air',ids:[2,3],t:900}]
 const flights=[{sim:[[250]]},{sim:[[55]]},{sim:[[540]]},{sim:[[580]]}]
 const job={running:true,ids:[0,1,2],done:0}
 const limit=horizon(job,cases,flights)
 assert.equal(limit,55)
 assert.equal(advanceClock(0,2,limit),2*defaultSpeed)
 assert.equal(advanceClock(54,2,limit),55)
 assert.equal(advanceClock(90,2,limit,600),90)
 assert.equal(advanceClock(50,.05,limit,600),55)
 assert.equal(advanceClock(55,.05,limit,120),55)
 assert.equal(advanceClock(55,.05,120,120),61)
 assert.equal(advanceClock(61,.05,Infinity,600),91)
 assert.equal(advanceClock(91,.05,Infinity,1),91.05)
 job.done=2
 assert.equal(horizon(job,cases,flights),540)
 job.done=3
 assert.equal(horizon(job,cases,flights),Infinity)
 job.done=0;job.running=false
 assert.equal(horizon(job,cases,flights),Infinity)
})
test('Custom rates must be positive whole numbers within the replay limits',()=>{
 assert.equal(defaultSpeed,5)
 for(const x of [1,5,15,20,30,60,77,120])assert.ok(validSpeed(x,speedLimits.national))
 assert.equal(validSpeed(121,speedLimits.national),false)
 assert.ok(validSpeed(600,speedLimits.atlanta))
 for(const x of [0,-1,1.5,NaN,Infinity,601])assert.equal(validSpeed(x,speedLimits.atlanta),false)
})
