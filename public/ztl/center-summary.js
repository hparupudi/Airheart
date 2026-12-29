import {centerModes,defaultMode} from './center-policy.js'
import {centerResults} from './center-results.js'
import {fmt} from '../workspace.js'

export function studySummary(world){
 const {schedule,plans}=centerResults
 if(!schedule||world.fleet.terminal?.hash!==schedule)return ''
 const mode=world.separationPolicy?.mode??defaultMode
 const {initial,deterministic,combined}=plans[mode]
 const active=world.review?.study&&!world.control&&mode===world.review.mode
 const other=Object.keys(plans).find(k=>k!==mode)
 const pct=(n,left)=>n?((1-left/n)*100).toFixed(2)+'%':'—'
 const row=(label,k)=>'<tr><td>'+(active?'<button data-study="'+k+'">'+label+' ↗</button>':label)+'</td><td>'+fmt(initial[k])+'</td><td>'+fmt(deterministic[k])+
  '</td><td>'+fmt(combined[k])+'</td><td>'+fmt(initial[k]-combined[k])+'</td><td><b>'+pct(initial[k],combined[k])+
  '</b></td><td>'+pct(initial[k],plans[other].crossScore[k])+'</td></tr>'
 function attribution(){
  if(!active)return ''
  const rows=Object.entries(world.review.study.groups).map(([scope,g])=>{
   const link=(key,n)=>'<button data-study="'+scope+'" data-outcome="'+key+'">'+fmt(n)+' ↗</button>'
   const created=g.changes.filter(x=>x.row.change==='New').length
   return '<tr><td>'+(scope==='high'?'Above 10,000 ft':'ZTL ARTCC')+'</td><td>'+link('solver',g.solver.length)+
    '</td><td>'+link('luna',g.luna.length)+'</td><td>'+fmt(created)+'</td><td>'+link('changes',g.changes.length)+
    '</td><td>'+link('existing',g.existing.length)+'</td></tr>'
  }).reverse()
  return '<h2>Inspect episodes in Conflicts</h2><div class="scrollTable"><table><thead><tr><th>Population</th><th>Resolved by solver</th><th>Resolved by Luna</th><th>New</th><th>New or worsened</th><th>Remaining</th></tr></thead><tbody>'+
   rows.join('')+'</tbody></table></div>'
 }
 return '<h2>Full-day Center benchmark · '+centerModes[mode]+'</h2>'+
  '<p>13 Nov 2026 UTC · Both final plans scored with '+centerModes[mode].toLowerCase()+' rules. Counts include fixed traffic. The two populations overlap.</p>'+
  '<div class="scrollTable"><table><thead><tr><th>Population</th><th>Initial</th><th>After solver</th><th>After Luna + RAG</th><th>Net cleared</th><th>'+centerModes[mode]+' cleared</th><th>'+centerModes[other]+' cleared</th></tr></thead><tbody>'+
  row('Above 10,000 ft','high')+row('ZTL ARTCC','artcc')+'</tbody></table></div>'+
  attribution()+
  (active?'<p>Playback uses the selected solver + Luna plan. Net cleared adds both resolution counts and subtracts new episodes. Worsened episodes overlap these categories. Change modes in Simulation.</p>':
  '<p>Saved benchmark only. Playback is separate. Use Simulation → Load full-day benchmark to inspect these paths.</p>')
}
