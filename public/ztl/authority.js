import {baselineGeography} from './geography.js'
import {sample} from './sample.js'
import {stateAt} from './transfers.js'
export {geography,configuration,current} from './geography.js'

export function owner(f,t,airports,world){
 if(world?.ledger||world?.mode==='causal'){
  const state=world.ledger?.snapshot(t),id=state?.flights[f.id]?.owner
  return id?state.roles[id]?.position:undefined
 }
 const candidate=stateAt(f,t,airports,world?.config)?.control
 if(candidate?.[0]!=='Advisory')return candidate
}
// Historical runway operations are a separate, narrowly scoped proxy.
export function authority(p,w,archived=false){
 if(w.mode==='causal'||w.ledger)return 'Use the causal trial verifier'
 const f=w.flights[p.id]
 if(!f||!Number.isFinite(p.at)||!Array.isArray(p.path)||!p.path.length)return 'Incomplete plan'
 // Legacy dispatch timestamps are rounded to the second, as in verify.js.
 const at=p.delay&&Math.round(f.sim[0][0])===p.at?Math.max(p.at,f.sim[0][0]):p.at
 // The immutable pre-transfer baseline was generated from geography.
 // Restoring its path does not manufacture acceptance for an unfinished exchange.
 const who=archived?baselineGeography(f,sample(f.sim,at),w.airports):owner(f,at,w.airports,w)
 if(p.kind==='Tower'&&w.log.some(r=>r[1]===p.id&&r[2]==='Tower'&&r[3]===p.site&&
    /^Cleared (for takeoff|to land)/.test(r[4])&&p.at<=r[0]+(r[4].startsWith('Cleared to land')?65:0))&&
    (p.delay||['release','goAround','runway','pace','stop'].includes(p.effect)))return
 if(!who||who[0]!==p.kind||who[1]!==p.site)return 'Requires facility coordination'
}
