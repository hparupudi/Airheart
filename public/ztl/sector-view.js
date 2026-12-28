import {$,clean,fmt} from '../workspace.js'
import {sectorSteps} from './sector-agents.js'

export async function runSectors(events,world,key,current){
 const run=sectorSteps({events},world,key)
 let since=performance.now()
 while(current()){
  const step=run.next()
  if(step.done)return step.value
  if(performance.now()-since>25){
   $('alertCount').textContent='Replaying sector assignments · '+Math.round(step.value*100)+'%'
   await new Promise(resolve=>setTimeout(resolve,0))
   since=performance.now()
  }
 }
}
export function sectorReport(run){
 const rows=Object.entries(run.effects).filter(([k])=>k!=='retained').map(([mode,n])=>
  '<tr><th>'+clean(mode)+'</th><td>'+fmt(n)+'</td></tr>').join('')
 const hub=a=>/^K(ATL|CLT) /.test(a.site)
 const controllers=agents=>'<table><thead><tr><th>Controller</th><th>Peak / limit</th><th>Offers / retained</th></tr></thead><tbody>'+
  agents.map(({id,peak,limit,actions,peers})=>{
   const name=peers.length?'<details><summary>'+clean(id)+'</summary>Coordinated with '+clean(peers.join(', '))+'</details>':clean(id)
   return '<tr><th>'+name+'</th><td>'+peak+' / '+limit+'</td><td>'+fmt(actions.offer||0)+' / '+fmt(actions.retain||0)+'</td></tr>'
  }).join('')+'</tbody></table>'
 const ordered=[...run.agents].sort((a,b)=>a.id.localeCompare(b.id,'en',{numeric:true}))
 const raw=run.rawCounts.MODELED_SHORTFALL||0
 const flagged=raw-run.roles.conflict
 const diagnostics=run.coverage.filter(a=>a.warnings.length)
 const local=run.rows.filter(r=>r.tower)
 const count=check=>fmt(local.filter(r=>check(r.tower)).length)
 return '<h3>Sector replay · '+run.coverage.length+' towered airports</h3>'+
  '<p>Simulated authorizations and controller decisions on unchanged paths. Sector locations mix historical charts and estimated coverage.</p>'+
  '<table><tbody><tr><th>Inferred conflicts</th><td>'+fmt(run.baseline.MODELED_SHORTFALL||0)+'</td></tr>'+rows+
  '<tr><th>Flags before telemetry checks</th><td>'+fmt(raw)+'</td></tr>'+
  '<tr><th>Unsupported flags</th><td>'+fmt(flagged)+'</td></tr>'+
  '<tr><th>Supported modeled conflicts</th><td>'+fmt(run.roles.conflict)+'</td></tr></tbody></table>'+
  '<p>Support covers track quality only. The '+fmt(run.roles.unresolved)+' episodes under telemetry review include '+fmt(flagged)+' flagged by the rules. None are counted as cleared.</p>'+
  '<details><summary>Runway and pattern evidence</summary><p>Candidate operations near towered airports. Counts are episodes, may overlap and include telemetry reviews. Runway geometry alone grants no clearance.</p>'+
  '<table><tbody><tr><th>Parallel geometry</th><td>'+count(c=>c.parallel)+'</td></tr>'+
  '<tr><th>Traffic pattern</th><td>'+count(c=>c.ops.some(o=>o?.pattern))+'</td></tr>'+
  ['touch-and-go','low approach'].map(phase=>'<tr><th>'+phase+'</th><td>'+count(c=>c.ops.some(o=>o?.phase===phase))+'</td></tr>').join('')+
  '</tbody></table><p>Runway ends excluded from tower visual approvals</p>'+
  diagnostics.map(a=>'<p>'+clean(a.id+' · '+a.warnings.join(', '))+'</p>').join('')+'</details>'+
  '<details><summary>Controller activity</summary><p>Deterministic controllers open extra positions as needed. Limits are simulation assumptions. Peak counts assigned aircraft. Expand a name to see handoff and traffic coordination partners.</p>'+
  controllers(ordered.filter(hub))+
  '<details><summary>Other jurisdictions and tracking areas</summary>'+controllers(ordered.filter(a=>!hub(a)))+'</details>'+
  '<p>Ground release and hold decisions are advisory. The offline maneuver study is separate.</p></details>'
}
