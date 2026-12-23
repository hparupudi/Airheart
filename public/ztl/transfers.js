import {callsign,station,frequency,report,operations} from './phraseology.js'
// Deterministic offline replay. Position envelopes and channel names are synthetic.
// Nothing here transmits, assigns a real frequency or approves a maneuver.
import {sample} from './sample.js'
import {geography,usesAtlanta,serviceWindow,inService} from './geography.js'

const label=([kind,id])=>kind==='ARTCC'?id:id+' '+kind
const same=(a,b)=>a?.[0]===b?.[0]&&a?.[1]===b?.[1]

// Retrospective display only. The causal ledger requires explicit evidence.
export function jurisdiction(f,p,airports,config){
 const site=geography(f,p,airports,config)
 if(site?.[0]!=='Advisory')return site
}

// Compile a track into an ordered ledger. Only the final commit changes control.
// Path replacement by the solver or a saved intervention invalidates the cache.
const cache=new WeakMap()
export function ledger(f,airports,config){
 const path=f.sim
 const hit=cache.get(path),regional=usesAtlanta(airports,config)
 if(hit&&hit.airports===airports&&hit.flight===f&&hit.config===config&&hit.regional===regional)return hit.events
 const events=[]
 if(!path?.length||f.stationary)return events
 cache.set(path,{airports,flight:f,events,config,regional})
 const call=callsign(f)
 let control,radio,serial=0,available=path[0][0],last,zone
 function add(t,phase,site,text,transfer='',speaker='',other=null){
  const [kind,id]=site||['Unknown','Unassigned']
  const row=[t,f.id,kind,id,text]
  Object.assign(row,{phase,transfer,speaker,other,control,radio,
   source:(speaker?'Simulated radio · '+speaker:'Coordination')+(transfer?' · '+transfer:'')})
  events.push(row)
 }
 function start(t,to){
  available=t
  control=radio=to
  add(t,'observed',to,to?'Track acquired · '+label(to):'Outside modeled coverage')
 }
 function cross(t,to){
  const from=control
  if(!to||!from){start(t,to);return}
  if(same(from,to)){
   if(events.at(-1)?.phase==='incomplete')add(t,'retained',from,'Returned to '+label(from)+' · Control unchanged')
   return
  }
  const key='H'+f.id+'-'+(++serial)
  // A newly opened facility cannot receive a retroactive check-in.
  const hours=regional&&serviceWindow(to)
  const earliest=hours&&!inService(hours,t-45)?Math.max(available,hours[0]):available
  const lead=Math.min(45,t-earliest)
  const route=label(from)+' → '+label(to)
  if(lead<8){
   add(t,'incomplete',from,route+' · Insufficient time for exchange',key,'',to)
   if(regional&&!inService(serviceWindow(from),t))start(t,undefined)
   available=t
   return
  }
  const at=ratio=>Math.max(earliest,t-lead*ratio)
  add(at(1),'requested',from,route+' · Transfer initiated',key,'',to)
  add(at(.86),'accepted',to,route+' · Accepted, control unchanged',key,'',from)
  add(at(.70),'contact',from,call+', contact '+station(to,f,from)+' '+frequency(to)+'.',key,'ATC')
  add(at(.52),'readback',from,frequency(to)+', '+call+'.',key,'Pilot')
  radio=to
  add(at(.30),'checkin',to,station(to,f,from)+', '+call+report(path,at(.30))+'.',key,'Pilot')
  add(at(.12),'acknowledged',to,call+', '+station(to,f,from)+', roger.',key,'ATC')
  control=to
  add(t,'transferred',to,route+' · Control transferred',key,'',from)
  available=t
 }
 for(const p of path){
  const target=jurisdiction(f,p,airports,config)
  if(!last||p.breakBefore){
   if(last)start(Math.min(last[0]+.001,p[0]),undefined)
   start(p[0],target)
  }else if(!same(zone,target)){
   // Refine the crossing within the same linear leg the replay samples.
   let lo=last[0],hi=p[0]
   while(hi-lo>.1){
    const mid=(lo+hi)/2
    if(same(jurisdiction(f,sample(path,mid),airports,config),target))hi=mid
    else lo=mid
   }
   cross(hi,target)
  }
  last=p;zone=target
 }
 return events
}

export function stateAt(f,t,airports,config){
 if(!f.sim?.length||t<f.sim[0][0]||t>f.sim.at(-1)[0])return
 return ledger(f,airports,config).findLast(row=>row[0]<=t)
}

export function replayFeeds({flights,airports,log}){
 // Keep controller records intact for saved-plan verification and solver parity.
 const instructions=[],navigation=[],coordination=[]
 for(const row of log){
  // Preserve original route guidance for the full history, separately from
  // reconstructed communications. A saved acceptance is not a second handoff.
  if(/^(Handoff accepted|Radar contact|Legacy position change)\./.test(row[4])){
   const msg=row[4].replace(/^[^.]+\.\s*/,'')
   if(msg){
    const note=row.slice()
    note[4]=callsign(flights[row[1]])+', '+msg[0].toLowerCase()+msg.slice(1)
    navigation.push(Object.assign(note,{source:'Baseline route guidance',original:row[4],phase:'guidance'}))
   }else{
    // A standalone record has no route text. Keep it as evidence without
    // allowing a legacy label to change the computed controller.
    coordination.push(Object.assign(row.slice(),{phase:'legacy',source:'Archived coordination'}))
   }
   continue
  }
  if(row.phase==='operation'){
   instructions.push(row)
   continue
  }
  const flight=flights[row[1]]
  for(const line of operations(row,flight)){
   if(line.speaker&&line[0]>row[0]+3){
    const site=stateAt(flight,line[0],airports)?.control
    if(site)[line[2],line[3]]=site
   }
   instructions.push(line)
  }
 }
 for(const f of flights)for(const row of ledger(f,airports)){
  if(row[0]<0||row[0]>=86400)continue
  if(row.speaker)instructions.push(row)
  else coordination.push(row)
  if(row.phase==='observed'&&row.control&&row[0]===f.sim[0][0]&&['ARTCC','TRACON'].includes(row[2])){
   const t=row[0],call=callsign(f),name=station(row.control,f)
   const first=ledger(f,airports).find(r=>r.speaker)?.[0]??Infinity
   if(t+3>f.sim.at(-1)[0]||t+3>=86400||t+3>=first)continue
   for(const [time,speaker,msg] of [[t,'Pilot',name+', '+call+report(f.sim,t)+'.'],[t+3,'ATC',call+', '+name+', roger.']]){
    instructions.push(Object.assign([time,f.id,row[2],row[3],msg],{speaker,phase:'initial',source:'Simulated radio · '+speaker+' · Entry'}))
   }
  }
 }
 const byTime=(a,b)=>a[0]-b[0]
 return {instructions:instructions.sort(byTime),coordination:coordination.sort(byTime),navigation}
}
