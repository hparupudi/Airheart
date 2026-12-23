// Entirely fictional evidence. Never attach these permissions to ADS-B flights.
import {Ledger} from './ledger.js'
export function fixture(date='2026-11-13'){
 const roles={},agreements=[],adjacent={}
 const positions={West:['ARTCC','Exercise West'],East:['ARTCC','Exercise East'],A80:['TRACON','A80'],Tower:['Tower','KATL']}
 const names=Object.keys(positions)
 for(const [i,id] of names.entries()){
  roles[id]={operator:'Seat '+(i+1),position:positions[id],online:true}
  adjacent[id]=[names[i-1],names[i+1]].filter(Boolean)
  for(const toRole of adjacent[id])for(const method of ['manual','automated','prearranged'])for(const scope of ['control','pointOut']){
   agreements.push({id:[id,toRole,method,scope].join('/'),fromRole:id,toRole,method,scope,verified:true,from:0,until:3600})
  }
 }
 return {date,roles,windows:[{from:0,until:3600,roles:positions,volumes:[],adjacent,agreements}]}
}
export function setup(flight='EX1',owner='West',lat=33,lon=-85,z=30000,track=90){
 return [
  {type:'register',owner},
  {type:'observe',value:[0,lat,lon,z,300,track],track:flight},
  {type:'sensor',value:{available:true,source:'exercise',precisionNM:.1,maxAgeSec:600}},
  {type:'identify',method:'exercise correlation',track:flight,until:600,evidence:'exercise track'},
  {type:'context',affected:[],conflicts:[],reference:'standard',rules:'IFR',regime:'domestic',service:'radar',wake:{applicable:false}},
  {type:'radio',recipient:flight},
  {type:'rvsm',value:'approved'}
 ].map((r,i)=>({source:owner,flight,id:flight+'-'+i,time:0,...r}))
}
export function exercise(reverse=false){
 const config=fixture(),ledger=new Ledger(config)
 const route=['West','East','A80','Tower']
 if(reverse)route.reverse()
 ledger.batch(setup('EX1',route[0]))
 const events=[]
 const add=(time,type,source,recipient,data={})=>events.push({id:'step-'+events.length,flight:'EX1',time,type,source,recipient,...data})
 add(10,'minimumFuel','EX1',route[0],{value:true,reason:'Crew declaration'})
 add(15,'request','EX1',route[0],{value:{status:'pending',kind:'assistance'}})
 for(let i=0;i<3;i++){
  const from=route[i],to=route[i+1],start=30+100*i,transferId='H'+(i+1),h={transferId,version:1}
  add(start,'initiate',from,to,{transferId,expires:start+90,method:'manual',conditions:{time:start+60,entry:true}})
  add(start+10,'evaluate',to,from,{...h,track:'EX1',restrictionsReviewed:true})
  add(start+20,'accept',to,from,{...h,ack:true})
  for(const [j,k] of ['minimumFuel','rvsm'].entries())add(start+25+j,'delivery',from,to,{notice:transferId+'/1/'+k,reason:(k==='rvsm'?'RVSM':'Minimum fuel')+' relayed'})
  add(start+30,'frequency',from,'EX1',{value:'exercise '+to})
  add(start+40,'radio',to,'EX1')
  add(start+50,'observe','exercise',to,{entry:to,track:'EX1',value:[start+50,33,-85+i*.2,30000,300,90]})
  add(start+60,'commit',from,to,h)
 }
 ledger.batch(events)
 return {ledger,config}
}
