// Simulated wake overlay for inferred and Monte Carlo modes.
// Historical assess() stays verified-only. Type, track and altitude are research
// proxies, not a facility wake assignment or a measured threshold crossing.
import {category} from './coverage.js'

const FT_PER_NM=6076.12
const LATERAL_NM=2500/FT_PER_NM
const SAME_DIR=45
const CROSSING=135

// JO 7110.126B Appendix A TBL A-1 common types, used as a simulated CWT map
// after that order was incorporated into JO 7110.65BB. Unlisted types stay unknown
// unless a family alias or weight-class fallback is documented below.
const CWT={
 A:'A225 A388',
 B:'A332 A333 A343 A345 A346 A359 B742 B744 B748 B772 B773 B77L B77W B788 B789 C5 C5M',
 C:'A306 A30B A310 B762 B763 B764 C17 DC10 K35R MD11',
 D:'A124 A339 A342 A3ST A400 A50 AN22 B1 B2 B52 B703 BLCF BSCA C135 C141 DC85 DC86 DC87 E3CF E3TF E6 E767 IL62 IL76 IL86 IL96 K35E KE3 L101 MYA4 R135 T144 T160 TU95 VMT B741 B743 B74D B74R B74S B78X',
 E:'B752 B753',
 F:'A318 A319 A320 A321 B712 B721 B722 B732 B733 B734 B735 B736 B737 B738 B739 C130 C30J CVLT DC93 DC95 DH8D E190 GL5T GLEX GLF5 GLF6 MD82 MD83 MD87 MD88 MD90',
 G:'AT43 AT72 CL60 CRJ1 CRJ2 CRJ7 CRJ9 CRJX DC91 DH8A DH8B DH8C E135 E145 SB20 SF34',
 H:'ASTR B190 BE40 B350 C560 C56X C680 C750 CL30 E120 F2TH FA50 FA7X GALX GLF2 GLF3 GLF4 H25B LJ31 LJ35 LJ45 LJ55 LJ60 SH36 SW4 E170 E45X E75L E75S F16 F18H F18S F900',
 I:'BE10 BE20 BE58 BE99 C208 C210 C25A C25B C402 C441 C525 C550 P180 PA31 PC12 SR22 SW3'
}
const FAMILY={A20N:'F',A21N:'F',B37M:'F',B38M:'F',B39M:'F'}
const byType=new Map(Object.entries(CWT).flatMap(([cwt,list])=>list.split(' ').map(type=>[type,cwt])))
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

export function wakeCategory(type){
 if(!type||type==='?')return {type:type||null,cwt:null,weightClass:null,source:'missing',reason:'Aircraft type missing'}
 if(byType.has(type)){
  const cwt=byType.get(type)
  return {type,cwt,weightClass:weightFromCwt(cwt),source:'tbl-a-1',reason:'Simulated CWT category from JO 7110.126B TBL A-1 type list'}
 }
 if(FAMILY[type]){
  const cwt=FAMILY[type]
  return {type,cwt,weightClass:weightFromCwt(cwt),source:'family',reason:'Simulated CWT family mapping from the listed parent type'}
 }
 const group=category({type,call:'X',hex:'',origin:['?'],dest:['??']},new Set())
 if(group==='light'||group==='rotor')
  return {type,cwt:null,weightClass:'small',source:'weight-class',reason:'Type is in the light or rotor list; modeled as Small'}
 if(group==='airliner'||group==='cargo')
  return {type,cwt:null,weightClass:'large',source:'modeled-fallback',reason:'Unlisted airline or cargo type modeled as Large'}
 if(group==='jet')
  return {type,cwt:null,weightClass:'small',source:'modeled-fallback',reason:'Unlisted business jet modeled as Small'}
 return {type,cwt:null,weightClass:'large',source:'modeled-fallback',reason:'Unlisted type modeled as Large'}
}
function weightFromCwt(cwt){
 if(cwt==='A')return 'super'
 if(cwt==='E')return 'B757'
 if('BCD'.includes(cwt))return 'heavy'
 if('FG'.includes(cwt))return 'large'
 if('HI'.includes(cwt))return 'small'
 return null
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
 if(!lead?.weightClass||!follow?.weightClass)return {h:null,reason:'En-route weight class unknown'}
 if(lead.weightClass==='super'){
  if(Number.isFinite(leader.baro)&&leader.baro<=24000&&Number.isFinite(leader.speed)&&leader.speed<250){
   const h={heavy:6,large:7,small:8,B757:7,super:5}[follow.weightClass]
   return {h:h??5,reason:'En-route super at or below FL240 and below 250 kt'}
  }
  return {h:5,reason:'En-route behind super'}
 }
 if(lead.weightClass==='heavy'){
  if(follow.weightClass==='heavy'||follow.weightClass==='super')return {h:4,reason:'En-route heavy behind heavy'}
  return {h:5,reason:'En-route large or small behind heavy'}
 }
 if(lead.weightClass==='B757'&&follow.weightClass==='small')return {h:4,belowFt:500,reason:'En-route small behind B757'}
 return {h:0,reason:'En-route table sets no extra wake minimum for this pair'}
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
  return {...base,known:true,applicable:false,h:0,reason:'Wake table not applied; position missing, radar minimum remains'}
 const delta=trackDelta(a.track,b.track)
 if(delta==null)return {...base,known:true,applicable:false,h:0,reason:'Wake table not applied; track missing, radar minimum remains'}
 const origin={lat:a.lat,lon:a.lon}
 if(delta>SAME_DIR){
  const path=delta>CROSSING?'opposite':'crossing'
  const pathReason=(path==='opposite'?'Opposite or reciprocal tracks':'Crossing tracks')+' · '+delta.toFixed(0)+'°'
  return {...base,leader:craft(a,catA),follower:craft(b,catB),path,pathReason,trackDelta:delta,
   known:true,applicable:false,h:0,reason:'Wake table not applied · '+pathReason}
 }
 const mean=((a.track+((b.track-a.track+540)%360-180)/2)+360)%360
 const aPos=project(origin,a,mean),bPos=project(origin,b,mean)
 if(Math.abs(aPos.along-bPos.along)<0.05)
  return {...base,path:'same-direction',known:true,applicable:false,h:0,
   reason:'Wake table not applied; leader and follower ambiguous, radar minimum remains'}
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
 if(!vertical.ok)
  return {...base,...geometry,known:true,applicable:false,h:0,reason:'Wake table not applied · '+vertical.text}
 if(site.id==='terminal'){
  const picked=smallCell(approachPair?approach:behind,null,null,leadCat,followCat)
  if(picked.unknown)return {...base,...geometry,known:true,applicable:false,h:0,
   reason:'Wake table not applied; category fallback incomplete, radar minimum remains'}
  const leadLabel=leadCat.cwt||leadCat.weightClass,followLabel=followCat.cwt||followCat.weightClass
  return {...base,...geometry,known:true,applicable:picked.h>0,h:picked.h,
   reason:(picked.conservative?'Conservative H/I modeled minimum · ':'')+(picked.blank?tableName+' sets no wake minimum for '+leadLabel+' then '+followLabel+'; radar minimum remains'
    :tableName+' · '+leadLabel+' then '+followLabel+' · '+picked.h+' NM')}
 }
 const enroute=enrouteMin(leadCat,followCat,leader)
 if(enroute.h==null)return {...base,...geometry,known:true,applicable:false,h:0,
  reason:'Wake table not applied; en-route weight fallback incomplete, radar minimum remains'}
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
