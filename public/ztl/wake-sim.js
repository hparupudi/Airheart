// Simulated wake overlay for inferred and Monte Carlo modes.
// Historical assess() stays verified-only. Type, track and altitude are research
// proxies, not a facility wake assignment or a measured threshold crossing.
import {wakeCategory} from './wake-type.js'
import {wake} from './separation-rules.js'
export {wakeCategory}

const FT_PER_NM=6076.12
const LATERAL_NM=2500/FT_PER_NM
const SAME_DIR=45
const CROSSING=135

const names={A:'Super',B:'Upper Heavy',C:'Lower Heavy',D:'Heavy',E:'B757',F:'Upper Large',G:'Lower Large',H:'Upper Small',I:'Lower Small'}
const cols='ABCDEFGHI'
const behind={
 A:[null,5,6,6,7,7,7,8,8],
 B:[null,3,4,4,5,5,5,5,5],
 C:[null,null,null,null,3.5,3.5,3.5,5,5],
 D:[null,3,4,4,5,5,5,5,5],
 E:[null,null,null,null,null,null,null,null,4],
 F:[null,null,null,null,null,null,null,null,null],
 G:[null,null,null,null,null,null,null,null,null],
 H:[null,null,null,null,null,null,null,null,null],
 I:[null,null,null,null,null,null,null,null,null]
}
const approach={
 A:[null,5,6,6,7,7,7,8,8],
 B:[null,3,4,4,5,5,5,5,6],
 C:[null,null,null,null,3.5,3.5,3.5,5,6],
 D:[null,3,4,4,5,5,5,6,6],
 E:[null,null,null,null,null,null,null,null,4],
 F:[null,null,null,null,null,null,null,null,4],
 G:[null,null,null,null,null,null,null,null,null],
 H:[null,null,null,null,null,null,null,null,null],
 I:[null,null,null,null,null,null,null,null,null]
}

function trackDelta(a,b){
 if(!Number.isFinite(a)||!Number.isFinite(b))return null
 return Math.abs((a-b+540)%360-180)
}
function project(origin,point,track){
 const east=(point.lon-origin.lon)*60*Math.cos(origin.lat*Math.PI/180)
 const north=(point.lat-origin.lat)*60,rad=track*Math.PI/180
 return {along:east*Math.sin(rad)+north*Math.cos(rad),lateral:Math.abs(east*Math.cos(rad)-north*Math.sin(rad))}
}
function cell(table,lead,follow){
 if(!lead||!follow)return {h:null,blank:false}
 const h=table[lead]?.[cols.indexOf(follow)]
 return {h:h??0,blank:h==null}
}
function smallCell(table,lead,follow,leadCat,followCat){
 const leadKeys=leadCat.cwt?[leadCat.cwt]:leadCat.weightClass==='small'?['H','I']:[]
 const followKeys=followCat.cwt?[followCat.cwt]:followCat.weightClass==='small'?['H','I']:[]
 if(!leadKeys.length||!followKeys.length)return {h:null,blank:false,unknown:true}
 const values=leadKeys.flatMap(l=>followKeys.map(f=>cell(table,l,f).h))
 if(values.some(h=>h!==values[0])){
  const h=Math.max(...values)
  return {h,blank:h===0,unknown:false,conservative:true}
 }
 return {h:values[0],blank:values[0]===0,unknown:false}
}
function enrouteMin(lead,follow,leader){
 if(!lead.weightClass||!follow.weightClass)return {h:null,reason:'En-route weight unknown'}
 const level=leader.baro??leader.alt,knots=leader.speed
 if(lead.weightClass==='super'&&level<=24000&&!Number.isFinite(knots))return {h:null,reason:'Super speed unknown'}
 const h=wake({kind:'enroute',lead:lead.weightClass,follow:follow.weightClass,level,
  knots:level>24000?250:knots})?.h??0
 return {h,reason:h?'En-route '+follow.weightClass+' behind '+lead.weightClass+' · '+h+' NM':'No additional en-route wake minimum'}
}
function facility(space,a,b){
 const controlling=space?.controlling
 if(['B','C','D'].includes(controlling))return {id:'terminal',reason:'Published Class '+controlling+' uses terminal CWT tables'}
 if(controlling==='A'||controlling==='E')return {id:'enroute',reason:'Class '+controlling+' uses en-route wake minima'}
 const low=[a.baro??a.alt,b.baro??b.alt].every(z=>Number.isFinite(z)&&z<10000)
 if(low)return {id:'terminal',reason:'Airspace unknown below 10,000 ft; terminal CWT tables used as a simulated facility assumption'}
 return {id:'enroute',reason:'Airspace unknown; en-route wake minima used as a simulated facility assumption'}
}
function verticalRelation(leader,follower,limit){
 const lead=leader.baro??leader.alt,follow=follower.baro??follower.alt
 if(!Number.isFinite(lead)||!Number.isFinite(follow))
  return {ok:false,delta:null,text:'Relative altitude unavailable'}
 const delta=follow-lead
 if(delta>0)return {ok:false,delta,text:'Follower '+Math.round(delta)+' ft above leader'}
 if(delta===0)return {ok:true,delta,text:'Follower level with leader'}
 if(-delta<limit)return {ok:true,delta,text:'Follower '+Math.round(-delta)+' ft below leader'}
 return {ok:false,delta,text:'Follower '+Math.round(-delta)+' ft below leader; wake vertical window is '+limit+' ft'}
}
function craft(ac,cat){
 return {call:ac.call,type:ac.type,cwt:cat.cwt,weightClass:cat.weightClass,source:cat.source}
}

export function simulateWake(a={},b={},context={}){
 const catA=wakeCategory(a.type),catB=wakeCategory(b.type)
 const base={simulated:true,verified:false,categoryA:catA,categoryB:catB,
  leader:null,follower:null,path:null,table:null,h:null,known:false,applicable:false}
 if(![a.lat,a.lon,b.lat,b.lon].every(Number.isFinite))
  return {...base,known:false,applicable:false,h:null,reason:'Wake table not applied; position missing, radar minimum remains'}
 const delta=trackDelta(a.track,b.track)
 if(delta==null)return {...base,known:false,applicable:false,h:null,reason:'Wake table not applied; track missing, radar minimum remains'}
 const origin={lat:a.lat,lon:a.lon}
 if(delta>SAME_DIR){
  const path=delta>CROSSING?'opposite':'crossing'
  const pathReason=(path==='opposite'?'Opposite or reciprocal tracks':'Crossing tracks')+' · '+delta.toFixed(0)+'°'
  return {...base,leader:craft(a,catA),follower:craft(b,catB),path,pathReason,trackDelta:delta,
   known:true,applicable:false,h:0,reason:'Wake table not applied · '+pathReason}
 }
 const mean=((a.track+((b.track-a.track+540)%360-180)/2)+360)%360
 const aPos=project(origin,a,mean),bPos=project(origin,b,mean)
 if(Math.abs(aPos.along-bPos.along)<0.05){
  // Abeam and clear of both possible corridors needs no leader assignment.
  if(project(a,b,a.track).lateral>LATERAL_NM&&project(b,a,b.track).lateral>LATERAL_NM)
   return {...base,path:'same-direction-offset',known:true,h:0,reason:'Outside both lateral wake corridors'}
  return {...base,path:'same-direction',known:false,applicable:false,h:null,
   reason:'Wake table not applied; leader and follower ambiguous, radar minimum remains'}
 }
 const leaderIsA=aPos.along>bPos.along
 const leader=leaderIsA?a:b,follower=leaderIsA?b:a
 const leadCat=leaderIsA?catA:catB,followCat=leaderIsA?catB:catA
 const lateral=project(leader,follower,leader.track).lateral
 const path=lateral<=LATERAL_NM?'directly-behind':'same-direction-offset'
 const pathReason=(path==='directly-behind'?'Directly behind or within 2,500 ft':'Same direction beyond 2,500 ft')+
  ' · track difference '+delta.toFixed(0)+'° · lateral '+lateral.toFixed(3)+' NM'
 const site=facility(context.space,a,b)
 const approachPair=leader.phase==='Arrival'&&follower.phase==='Arrival'&&leader.runway&&leader.runway===follower.runway
 const tableName=site.id==='terminal'?(approachPair?'TBL 5-5-2 on approach':'TBL 5-5-1 directly behind'):'5-5-4f en route'
 const belowLimit=site.id==='enroute'&&leadCat.weightClass==='B757'&&followCat.weightClass==='small'?500
  :site.id==='terminal'&&leadCat.cwt==='E'?500:1000
 const vertical=verticalRelation(leader,follower,belowLimit)
 const geometry={leader:craft(leader,leadCat),follower:craft(follower,followCat),path,pathReason,
  lateralNM:lateral,trackDelta:delta,relativeFt:vertical.delta,relative:vertical.text,
  facility:site.id,facilityReason:site.reason,table:tableName,belowLimit}
 if(path==='same-direction-offset')
  return {...base,...geometry,known:true,applicable:false,h:0,reason:'Wake table not applied · '+pathReason+' · '+vertical.text}
 if(vertical.delta==null)return {...base,...geometry,reason:vertical.text}
 if(!vertical.ok)
  return {...base,...geometry,known:true,applicable:false,h:0,reason:'Wake table not applied · '+vertical.text}
 if(site.id==='terminal'){
  const picked=smallCell(approachPair?approach:behind,null,null,leadCat,followCat)
  if(picked.unknown)return {...base,...geometry,
   reason:'Wake table not applied; category fallback incomplete, radar minimum remains'}
  const leadLabel=leadCat.cwt||leadCat.weightClass,followLabel=followCat.cwt||followCat.weightClass
  return {...base,...geometry,known:true,applicable:picked.h>0,h:picked.h,
   reason:(picked.conservative?'Conservative H/I modeled minimum · ':'')+(picked.blank?tableName+' sets no wake minimum for '+leadLabel+' then '+followLabel+'; radar minimum remains'
    :tableName+' · '+leadLabel+' then '+followLabel+' · '+picked.h+' NM')}
 }
 const enroute=enrouteMin(leadCat,followCat,leader)
 if(enroute.h==null)return {...base,...geometry,reason:enroute.reason}
 return {...base,...geometry,known:true,applicable:enroute.h>0,h:enroute.h,reason:enroute.reason}
}

export function wakeLines(wake){
 if(!wake)return []
 const lead=wake.leader,follow=wake.follower
 return [
  wake.simulated?'Simulated wake · not a verified facility assignment':null,
  lead?'Leader '+(lead.call||'unknown')+' · '+(lead.type||'?')+' · '+(lead.cwt?'Category '+lead.cwt+' · '+names[lead.cwt]:lead.weightClass||'category unknown'):null,
  follow?'Follower '+(follow.call||'unknown')+' · '+(follow.type||'?')+' · '+(follow.cwt?'Category '+follow.cwt+' · '+names[follow.cwt]:follow.weightClass||'category unknown'):null,
  wake.pathReason||null,
  wake.relative||null,
  wake.table?(wake.table+(wake.facilityReason?' · '+wake.facilityReason:'')):null,
  wake.reason||null
 ].filter(Boolean)
}
