import assert from 'node:assert/strict'
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {procedures} from './terminal-air.js'
import {matchedBranches,applies,checkedLimits} from './procedure-data.js'
import {distance} from '../public/engine.js'

// Recheck persisted coordinates and times with a sweep, without the
// scheduler's time buckets, leg velocities or candidate selection.
export function surfaceAudit(){
 const fields=new Map()
 function add(id,rows,owner){
  if(!fields.has(id))fields.set(id,[])
  for(let i=1;i<rows.length;i++){
   const a=rows[i-1],b=rows[i]
   if(b[0]>a[0]&&(a[3]==null||b[3]==null))fields.get(id).push({a,b,owner})
  }
 }
 function check(airports){
  let pairs=0,legs=0
  for(const [id,parts] of fields){
   const scale=Math.cos(airports[id].p[0]*Math.PI/180)
   const value=({a,b},k,t)=>a[k]+(b[k]-a[k])*(t-a[0])/(b[0]-a[0])
   parts.sort((a,b)=>a.a[0]-b.a[0])
   for(const [i,u] of parts.entries()){
    if(u.owner!=null)legs++
    for(let j=i+1;j<parts.length&&parts[j].a[0]<=u.b[0];j++){
     const v=parts[j]
     if(u.owner===v.owner)continue
     pairs++
     const delta=(k,t)=>(value(u,k,t)-value(v,k,t))*60*(k===2?scale:1)
     const t=v.a[0],end=Math.min(u.b[0],v.b[0])
     const x=delta(2,t),y=delta(1,t),dx=delta(2,end)-x,dy=delta(1,end)-y
     const ratio=Math.max(0,Math.min(1,-(dx*x+dy*y)/(dx*dx+dy*dy||1)))
     assert.ok(Math.hypot(x+ratio*dx,y+ratio*dy)>=.015-1e-9,'Surface overlap at '+id+' '+u.owner+'/'+v.owner)
    }
   }
  }
  console.log({legs,pairs})
 }
 return {add,check}
}
export function procedureAudit(airports,terminal,args){
 const [source,cifp,weather]=args
 const unzip=(zip,file)=>execFileSync('unzip',['-p',zip,file],{maxBuffer:65e6,encoding:'utf8'})
 const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex')
 assert.equal(hash(cifp),terminal.cifpHash)
 assert.equal(hash(source),'43d9ab6c5225f71f5e61f754c14a9afacdaf06bfd62cfb29ebfd798bc0fb611b')
 const db=matchedBranches(procedures(unzip(source,'STARDP.txt'),airports),unzip(cifp,'FAACIFP18'))
 const {frames}=JSON.parse(fs.readFileSync(weather))
 let branches=0,altitudes=0,speeds=0
 for(const p of Object.values(terminal.entries)){
  const expected=[]
  for(const e of p.events){
   const code=e.dep?p.sid:p.star,branch=e.dep?p.sidBranch:p.starBranch
   if(!code)continue
   assert.ok(applies(branch,e.runway))
   const named=p.route.filter(r=>r[4]===code)
   const match=db.get((e.dep?'D':'S')+e.id).find(b=>b.code===code&&b.runway===branch&&b.fixes.length===named.length&&
    b.fixes.every((f,i)=>f.name===named[i][1]&&f.lat===named[i][2]&&f.lon===named[i][3]))
   assert.ok(match,code+' '+branch)
   branches++
   if(match.climb)expected.push({fix:'CLIMB',min:match.climb})
   for(const f of match.fixes)expected.push({fix:f.name,...f.limit})
  }
  assert.equal(expected.length,p.limits.length)
  const air=p.path.filter(r=>r[3]!=null)
  let prior=-1
  for(const [i,l] of p.limits.entries()){
   const at=air.findIndex(r=>r[0]===l.t)
   assert.ok(at>prior);prior=at
   const [,lat,lon]=air[at],fix=p.route.find(r=>r[1]===l.fix&&distance({lat,lon},{lat:r[2],lon:r[3]})<=1.501)
   assert.ok(fix)
   const checks=checkedLimits(air,[{at,...expected[i]}],frames)
   assert.ok(checks)
   assert.deepEqual(JSON.parse(JSON.stringify(checks[0])),l)
   if(l.min!=null||l.max!=null)altitudes++
   if(l.kt)speeds++
  }
 }
 console.log({branches,altitudes,speeds})
}
