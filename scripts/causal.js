// Offline, independent runs. Never import the provider, worker or legacy planner.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Ledger} from '../public/ztl/ledger.js'
import {exercise,fixture,setup} from '../public/ztl/exercise.js'
import {decideAt,commitTrial} from '../public/ztl/causal.js'
import {evaluateDecision,report} from '../public/ztl/evaluator.js'
const read=name=>JSON.parse(gunzipSync(readFileSync(new URL('../public/ztl/'+name+'.json',import.meta.url))))
function historical(time){
 const ledger=new Ledger({roles:{},date:'2026-11-13'}),events=[]
 for(let i=0,count=read('region').flights.length;i*500<count;i++){
  const reports=read('reports'+i)
  read('paths'+i).forEach(([observations],j)=>{
   // No inferred endpoints, metadata, scheduled times or future interpolation.
   const prefix=[...observations,...reports[j]].filter(p=>p[0]<=time&&p[0]>=time-30).sort((a,b)=>a[0]-b[0])
   if(!prefix.length)return
   const flight='segment-'+(500*i+j),source='recorded ADS-B'
   events.push({time:prefix[0][0],id:flight,flight,source,type:'register',exception:'unassigned'})
   for(const [n,p] of prefix.slice(-2).entries())events.push({time:p[0],flight,id:flight+'-'+n,source,type:'observe',value:p})
  })
 }
 ledger.batch(events)
 // No matched local authority, precision, clearance or controller records.
 return ledger
}
function crossing(){
 const l=new Ledger(fixture())
 for(const [flight,x,track] of [['EX1',-85,90],['EX2',-84.68,270]]){
  l.batch(setup(flight,'West',33,x,30000,track))
  l.append({id:'scope-'+flight,source:'West',type:'context',flight,time:0,terrain:true,recovery:true,
   noticeReview:true,probeUntil:5,authorization:{from:0,until:300,verified:true,scope:'vertical',owner:'West'},
   restrictions:[],limits:{minFt:27000,maxFt:33000}})
 }
 return l
}
function run(cohort,make,time,evaluation){
 const start=performance.now(),l=make()
 const decision=decideAt(l,time),before=l.snapshot(time)
 if(decision.trial)commitTrial(l,decision.trial,time)
 const after=l.snapshot(time)
 const changed=Object.fromEntries(Object.values(after.flights).filter(f=>f.trial).map(f=>[f.id,f.trial]))
 const score=evaluateDecision(before,evaluation?.()||{},changed)
 console.log(JSON.stringify(report(cohort,after,decision,score,performance.now()-start)))
}
if(process.argv[2]==='--at'){
 const t=Number(process.argv[3])
 if(!Number.isInteger(t)||t<0||t>=86400)throw Error('Expected UTC second 0–86399')
 run('Recorded segments with reports in prior 30 s',()=>historical(t),t)
}else if(process.argv[2]){
 const {config,events,time,reference}=JSON.parse(readFileSync(process.argv[2]))
 run('Local scenario',()=>{const l=new Ledger(config);l.batch(events.filter(e=>e.time<=time));return l},time,()=>reference)
}else{
 for(const reverse of [false,true])run(reverse?'Synthetic departure':'Synthetic arrival',()=>exercise(reverse).ledger,300)
 run('Synthetic crossing',crossing,0,()=>({
  EX1:[[0,33,-85,30000,300,90],[120,33,-84.8,30000,300,90]],
  EX2:[[0,33,-84.68,30000,300,270],[120,33,-84.88,30000,300,270]]
 }))
}
