import {$,clean} from '../workspace.js'
import {clock} from './sample.js'
import {comparison} from './comparison.js'
import {title} from './fleet-review-view.js'
import {classes} from './separation.js'
import {rules} from './separation-rules.js'
import {conflictRole} from './modes.js'
import {wakeLines} from './wake-sim.js'
const names=['Compliant','Suspected','Indeterminate','Insufficient data','Confirmed']
export const modeledNames={MODELED_SHORTFALL:'Modeled shortfall',MODELED_COMPLIANT:'Modeled compliant',NO_OBLIGATION:'No obligation',SEQUENCING:'Sequencing',ADVISORY:'Advisory',INDETERMINATE:'Indeterminate',INSUFFICIENT_TELEMETRY:'Insufficient data'}
const fmt=(n,d=1)=>n==null?'—':n.toLocaleString('en-US',{maximumFractionDigits:d})
export const badge=e=>{
 const status=(e.sectorResult||e.assessment).classification
 const label=names[classes.indexOf(status)]||modeledNames[status]||status
 return '<span class="assessment" data-status="'+status+'">'+label+'</span>'
}
export function results({real,sim},world){
 const row=(label,fn)=>'<tr><th>'+clean(label)+'</th>'+[real,sim].map(s=>'<td>'+fn(s)+'</td>').join('')+'</tr>'
 const table=body=>'<table><thead><tr><th>13 Nov · UTC</th><th>ADS-B</th><th>'+title(world.review)+'</th></tr></thead><tbody>'+body+'</tbody></table>'
 return '<h3>Common observability</h3>'+table(row('Raw proximity episodes',s=>fmt(s.events.length))+
  row('Detection intervals',s=>fmt(s.hits))+
  row('Aircraft-hours',s=>fmt(s.seconds/3600))+row('Per 1,000 h',s=>fmt(s.rate))+
  row('Inside after uncertainty',s=>fmt(s.common.inside||0))+row('Raw duration · h',s=>fmt(s.duration/3600))+row('Supported · h',s=>fmt(s.supported/3600))+
  row('Median · s',s=>fmt(s.median))+row('Marginal',s=>fmt(s.common.marginal||0))+
  row('Closest · NM / ft',s=>s.closest?fmt(s.closest[0],3)+' / '+fmt(s.closest[1]):'—')+
  [...new Set([...Object.keys(real.limits),...Object.keys(sim.limits)])].map(k=>row(k,s=>fmt(s.limits[k]||0))).join(''))+
  '<p>Same continuous test on each full airborne track. Raw candidates include unsupported intervals. Generated positions are exact. The 30 s gap limit and observation allowances apply only to reconstructed tracks. The closest simultaneous pair excludes unsupported events.</p>'+
  '<h3>Operational evidence</h3>'+table(classes.map((k,i)=>row(names[i],s=>fmt(s.counts[k]))).join('')+
  row('Runway data warnings',s=>fmt(s.runwayReview))+
  row('Supported shortfall · s',s=>fmt(s.below))+
  row('Additional searches with shortfall',s=>fmt(s.additional.length))+
  [...new Set([...Object.keys(real.contexts),...Object.keys(sim.contexts)])].map(k=>row(k,s=>fmt(s.contexts[k]||0))).join(''))+
  '<p>Unknown service, wake and clearance evidence prevent a safety finding. Zero established shortfalls can reflect missing evidence. Indeterminate cases remain unresolved. Fixed background is included.</p>'+
  '<h3>Simulation actions</h3>'+table(row('Applied review changes',s=>s===real?'—':world.review?fmt(world.review.accepted):'Review off'))+
  '<p>Saved edits are counted separately. Operational resolutions remain unverified.</p>'
}
function modeledBlock(e){
 const modeled=e.sectorResult
 if(!modeled)return ''
 const sector=modeled.sector,tower=modeled.tower
 const local=tower?'<h3>'+clean(tower.site)+' · runway candidates</h3>'+
  tower.ops.map((op,i)=>'<p>'+clean(e.callsigns[i]+' · '+(op?
   [op.runway,op.phase,op.pattern?'pattern':'',op.leg,op.validated?'':'reference only'].filter(Boolean).join(' · '):'runway uncertain'))+'</p>').join('')+
  (tower.action?'<p>'+clean(tower.action+' · '+tower.response)+'</p>':'')+
  (tower.parallel?'<p>'+clean(tower.kind)+' · '+fmt(tower.spacingFt)+' ft between axes. Geometry alone cannot establish clearance.</p>':''):''
 const rules=(modeled.flightRules||[]).map((r,i)=>clean((e.callsigns[i]||'')+' · '+(r.rule||'UNKNOWN')+' · '+(r.provenance||'unknown')+(r.confidence!=null?' · score '+r.confidence.toFixed(2)+' uncalibrated':'')+(r.retrieved?.length?' · '+r.retrieved.map(card=>card.id).join(', '):'')))
 const space=modeled.airspace
 const role=conflictRole(modeled.classification)
 const roleText=role==='conflict'?'Modeled conflict under the applicable IFR/VFR and airspace rule':
  role==='cleared'?'Cleared by the applicable modeled rule; collision risk stays separate':
  'Telemetry review · before screening, the rule result was '+clean(modeledNames[modeled.rawClassification]||modeled.rawClassification)
 return '<h3>Sector replay</h3>'+
  '<p>'+clean(modeled.classification)+' · '+clean(modeled.explanation||'')+'</p>'+
  (sector?'<p>Simulated control · '+clean(sector.controllers.join(' / '))+' · '+clean(sector.mode)+
   (sector.runways?' · '+clean(sector.runways.join(' / ')):'')+'</p>':'')+
  '<p>'+roleText+'.</p>'+local+
  '<p>Simulated result. Historical assessment remains '+clean(e.assessment.classification)+'.</p>'+
  rules.map(s=>'<p>'+s+'</p>').join('')+
  (space?'<p>Airspace '+clean(space.a.class)+' / '+clean(space.b.class)+' · '+clean(space.reason)+'</p>':'')+
  (modeled.service?'<p>Service '+clean(modeled.service.obligation)+' · '+clean(modeled.service.reason)+'</p>':'')+
  (modeled.collisionRisk?'<p>Collision-risk screen '+clean(modeled.collisionRisk.screen)+' · '+(modeled.collisionRisk.inside?'inside':'outside or unavailable')+'</p>':'')+
  (modeled.wake?'<h3>Wake overlay</h3>'+wakeLines(modeled.wake).map(s=>'<p>'+clean(s)+'</p>').join(''):'')
}
function details(e,side,world){
 const a=e.assessment,sim=side==='sim',dialog=$('separationDialog')
 const actions=sim?world.log.filter(r=>e.ids.includes(r[1])&&r[0]<=e.end&&r[0]>=e.start-600).map(r=>clock(r[0])+' '+world.flights[r[1]].call+' · '+r[4]):[]
 if(sim)for(const d of world.review?.decisions||[])if(d.status==='accepted'&&e.ids.includes(d.changedId))
  actions.push(clock(d.t)+' · '+world.flights[d.changedId].call+' · '+d.reason)
 const lines=rows=>rows.map(s=>'<p>'+clean(s)+'</p>').join('')
 $('sepTitle').textContent=e.callsigns.join(' / ')+' · '+(sim?title(world.review):'ADS-B')
 $('sepBody').innerHTML=badge(e)+' · '+clock(e.start)+' – '+clock(e.end)+' UTC · '+fmt(e.duration,3)+' s'+
  modeledBlock(e)+
  '<h3>Simultaneous closest approach</h3><p>'+fmt(e.horizontal,3)+' NM / '+fmt(e.verticalFt)+' ft at '+clock(e.t)+' · '+fmt(e.slant)+' ft slant range</p>'+
  '<p>Raw screen '+e.h+' NM / '+e.v+' ft · '+e.common+' · '+fmt(e.supported)+' s supported. Separate minima '+fmt(e.minH,3)+' NM and '+fmt(e.minV)+' ft can occur at different times.</p>'+
  '<h3>Historical assessment · '+clean(a.context)+'</h3>'+lines([a.rationale,...a.missing.length&&!a.rationale.startsWith('Missing ')?['Unverified · '+a.missing.join(', ')]:[],
   'Applicable NM / ft / seconds · '+[a.h,a.v,a.seconds].map(x=>x??'—').join(' / ')+' · Wake '+(a.wake?JSON.stringify(a.wake):'unknown'),
   'Established shortfall · '+fmt(e.belowSeconds)+' s',...a.sources])+
  '<p>Screen references only · '+clean(rules.eram.source)+' · §4-5-1 · §5-5-4f–j</p>'+
  lines(e.runwayWarnings.map(w=>'Runway withheld · '+w))+
  lines(e.intervals.map(i=>'Shortfall · '+fmt(i.start,4)+'–'+fmt(i.end,4)+' s UTC'+(i.t!=null?' · Interior witness '+fmt(i.t,4)+' s':'')))+
  '<h3>Track evidence</h3>'+lines(e.aircraft.map(p=>{
   const q=p.quality
   return [p.call,p.type,p.facility&&'Control estimate '+p.facility,p.airspace&&'Class '+p.airspace,p.phase,p.runway,p.departure,p.star,
    q.source==='model'?'Exact model position':'Reconstructed ADS-B',q.reason||(q.interpolated?'Interpolated':'Track point'),fmt(q.from,2)+'–'+fmt(q.to,2)+' s UTC','nearest '+fmt(q.age)+' s'].filter(Boolean).join(' · ')
  }))+lines(['Longest bracket '+fmt(e.maxGap)+' s · '+(e.uncertainty.nm==null?'Uncertainty unavailable':'Pair uncertainty ±'+fmt(e.uncertainty.nm,3)+' NM / ±'+fmt(e.uncertainty.ft)+' ft'),...e.issues])+
  '<details><summary>Context and severity changes · '+e.timeline.length+'</summary>'+lines(e.timeline.map(s=>clock(s.start)+' · '+s.label+' · '+s.context+' · Tier '+s.rank+' · '+s.classification))+'</details>'+
  (sim?'<h3>Modeled instructions and review</h3>'+lines(actions.length?actions:['No nearby instruction recorded.']):'')
 dialog.showModal()
 dialog.scrollTop=0
}
export function assessmentButton(e,key,world){
 const el=document.createElement('button')
 el.id='openAssessment';el.innerHTML=badge(e)+' · Details'
 el.onclick=()=>details(e,key,world)
 return el
}
export function logEncounters(world,id,jump){
 const box=$('logEncounters'),button=document.createElement('button')
 box.replaceChildren(button)
 button.textContent='Inspect ADS-B and current plan encounters'
 button.onclick=async()=>{
  button.disabled=true
  try{
   const result=await comparison(world,s=>button.textContent=s)
   if(!button.isConnected)return
   const rows=[]
   for(const side of ['real','sim'])for(const e of [...result[side].events,...result[side].additional].filter(e=>e.ids.includes(id)).sort((a,b)=>a.t-b.t)){
    const link=document.createElement('button')
    link.innerHTML=clock(e.t)+' · '+(side==='real'?'ADS-B':title(world.review))+' · '+clean(e.callsigns.join(' / '))+' · '+badge(e)
    link.onclick=()=>{$('flightLog').close();jump(e,side);details(e,side,world)}
    rows.push(link)
   }
   box.replaceChildren(...rows)
   if(!rows.length)box.textContent='No airborne proximity for this segment.'
  }catch{button.disabled=false;button.textContent='Scan failed · Retry'}
 }
}
