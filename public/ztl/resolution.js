import {build} from './trajectory.js'
import {screen} from './screen.js'

// Normalize equivalent encodings without inventing a maneuver or parsing prose.
// A zero pace change leaves a participant on its current path for the joint screen.
function normalized(a){
 if(['stop','release'].includes(a.effect)&&a.durationSec>0&&a.durationSec===a.delaySec)
  return {...a,durationSec:0}
 return a
}
function unchanged(a){
 return a.effect==='pace'&&['delaySec','durationSec','turnDeg','speedKt','altitudeFt'].every(k=>a[k]===0)
   &&!a.level&&!a.via.length
}
export function resolution(e,result,w){
 const audit={key:e.key,at:e.t,id:e.ids[result.actions[0]?.aircraft??0],kind:e.kind,site:e.site,
  ok:false,source:'LLM',label:'Unresolved',reason:result.reason,suggestion:result.instruction,
  actions:result.actions,version:4,disposition:result.disposition??'proposal'}
 if(audit.disposition!=='proposal'){
  audit.why=({abstain:'Abstained',coordinationRequired:'Coordination required',humanReview:'Human review'})[audit.disposition]||'Unsupported disposition'
  return {audit,plans:[]}
 }
 try{
  const actions=result.actions.map(normalized).filter(a=>!unchanged(a))
  if(!actions.length)throw new RangeError('No trajectory change')
  if(new Set(result.actions.map(a=>a.aircraft)).size!==result.actions.length)throw new RangeError('Multiple effects for one aircraft')
  const plans=actions.map(a=>build(a,e,w))
  audit.id=plans[0].id
  screen(e,w,plans)
  audit.ok=true
  audit.why='Passed checks'
  audit.label=plans.map(p=>w.flights[p.id].call+' · '+p.label).join(' / ')
  return {audit,plans,encounter:e}
 }catch(error){
  if(!(error instanceof RangeError))throw error
  audit.why=error.message
  return {audit,plans:[]}
 }
}
