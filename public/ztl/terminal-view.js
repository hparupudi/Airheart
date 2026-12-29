import {studySummary} from './center-summary.js'
import {centerModes} from './center-policy.js'
import {validateSchedule} from './runway-validation.js'
import {title,totals} from './fleet-review-view.js'
import {$,clean,fmt,icon} from '../workspace.js'
import {clock} from './sample.js'
import {archivedHigh,resolutionTable} from './artcc.js'

const operation=e=>e.dep?'Departure':'Arrival'
function procedure(p,e){
 const code=e.dep?p.sid:p.star
 if(!code)return e.dep?'Modeled climb':'Modeled approach'
 return (e.dep?'SID':'STAR')+' fixes · '+code
}
function constraints(p){
 if(!p?.limits)return ''
 const rules=p.limits.filter(l=>l.min!=null||l.max!=null||l.kt).map(l=>{
  const range=l.min!=null&&l.max!=null?l.min===l.max?fmt(l.min):fmt(l.min)+'–'+fmt(l.max):l.min!=null?'≥ '+fmt(l.min):l.max!=null?'≤ '+fmt(l.max):''
  return [l.fix,range&&range+' ft',l.kt&&'≤ '+fmt(l.kt)+' kt'].filter(Boolean).join(' ')
 })
 return (p.sid||p.star?'<p>Published fixes on '+clean([p.sidBranch,p.starBranch].filter(Boolean).join(' / '))+'. Connections and runway transitions use modeled turns. '+(rules.length?'Screened limits at modeled samples · '+clean(rules.join(' · '))+'. Speed uses a wind-adjusted airspeed proxy.':'')+'</p>':'')
}
const stand=e=>e.stand?'Estimated parking · '+e.stand+' · '+fmt(e.taxi)+' s taxi'+(e.via.length?' via '+e.via.join(' → '):''):'Runway roll only · No taxi route'
const wind=e=>Math.abs(e.tail)+' kt '+(e.tail>0?'tailwind':'headwind')
const plans=terminal=>Object.values(terminal.entries)
export function applyTerminal(flights,airports,log,fleet,terminal,metrics){
 if(terminal.version!==1)throw Error('Unsupported terminal version')
 const events=[]
 for(const a of Object.values(airports))a.events=[]
 const planner=new Map(log.map(row=>[row[1],row]))
 log.length=0
 for(const f of flights){
  if(!f.fleet.path)continue
  const p=terminal.entries[f.id]
  f.fuel=terminal.fuel[f.id]
  if(!p){
   f.fallback=terminal.fallback[f.id]
   const row=planner.get(f.id)
   log.push([row[0],f.id,'Planner','ZTL',row[4]+(f.fallback?' · Airport schedule unavailable · '+f.fallback:'')])
   continue
  }
  if(f.fleet.key!==p.key)throw Error('Incompatible terminal plan')
  f.terminal=p
  f.simSource='model'
  f.runwayChecks=validateSchedule(airports,p.events)
  f.route=p.route;f.sim=p.path;f.simStats=metrics(f.sim)
  f.times[2]=p.path[0][0];f.times[3]=p.path.at(-1)[0]
  const via=f.route.map(r=>r[4]+' '+r[1]).join(' → ')||'Direct'
  log.push([f.times[2],f.id,'Planner','ZTL','Scheduled route · '+via+' · Peak '+fmt(Math.max(...f.sim.map(r=>r[3])))+' ft'])
  for(const e of p.events){
   events.push({...e,f})
   airports[e.id].events.push([e.at,f])
   const push=(t,kind,text)=>log.push([t,f.id,kind,e.id,text])
   push(e.dep?e.edge:Math.max(f.times[2],e.at-480),'Procedure',procedure(p,e)+' · Runway '+e.runway+
    (e.dep&&p.delay?' · Release +'+p.delay+' s':!e.dep&&p.meter?' · Metering +'+p.meter+' s':''))
   if(!e.dep&&p.hold)push(p.hold.at,'Hold','Modeled racetrack · '+p.hold.seconds+' s')
   push(e.at,'Runway',operation(e)+' · Runway '+e.runway+' · '+e.wake+' wake · '+wind(e))
   if(e.stand)push(e.dep?e.edge:e.at+e.roll,'Taxi',stand(e))
   for(const c of e.crossings)push(c.at,'Crossing','Cross runway '+c.runway+' · Modeled slot')
  }
 }
 log.sort((a,b)=>a[0]-b[0])
 for(const a of Object.values(airports))a.events.sort((a,b)=>a[0]-b[0])
 Object.assign(fleet.scans,terminal.scans)
 fleet.terminal=terminal
 terminal.events=events.sort((a,b)=>a.at-b.at)
}

export function artccSummary(world){
 const {fleet,review,artccScan}=world
 const initial=archivedHigh(fleet.initialHigh)
 const combined=archivedHigh(fleet.scans['terminal/10000/sim']||fleet.stats.high)
 const luna=review&&!review.mode?archivedHigh(review.scans['terminal/10000/sim']):null
 const rates=resolutionTable({initialHigh:initial,combinedHigh:combined,lunaHigh:luna,artcc:artccScan})
 const scan=artccScan||{}
 const count=s=>s?.count??s?.events?.length
 const live=scan.status?'<p data-artcc-status>'+scan.status+'</p>':
  '<div class="scrollTable"><table><thead><tr><th>ZTL ARTCC windows · '+(centerModes[world.separationPolicy?.mode]||'Original')+'</th><th>ADS-B</th><th>Deterministic</th><th>'+(review?.provider==='mock'?'Mock':review?.groups?'Archived Luna':'Luna')+'</th></tr></thead><tbody>'+
  '<tr><td>En-route conflicts</td><td>'+(count(scan.real)!=null?fmt(count(scan.real)):'—')+'</td><td>'+(count(scan.deterministic)!=null?fmt(count(scan.deterministic)):'—')+'</td><td>'+(count(scan.luna)!=null?fmt(count(scan.luna)):'—')+'</td></tr>'+
  '<tr><td>Review resolved of deterministic remainder</td><td colspan="3">'+rates.cell(rates.artccLuna)+'</td></tr>'+
  '</tbody></table></div>'
 return '<h2>En-route conflict resolution</h2>'+
  '<p>ZTL ARTCC management uses the replay geography. Terminal assignment is considered at or below 16,000 ft. Above 16,000 ft the modeled owner is ZTL ARTCC. Chart sector floors remain 0, 11,000, 13,000, 24,000, 30,000 and 35,000 ft. Enter and exit times follow those altitude thresholds on each simulated path.</p>'+
  '<div class="scrollTable"><table><thead><tr><th>Archived ≥ 10,000 ft en-route episodes</th><th>Initial</th><th>Deterministic</th><th>Luna</th></tr></thead><tbody>'+
  '<tr><td>Conflicts remaining</td><td>'+(initial!=null?fmt(initial):'—')+'</td><td>'+(combined!=null?fmt(combined):'—')+'</td><td>'+(luna!=null?fmt(luna):'—')+'</td></tr>'+
  '<tr><td>Resolved from the previous stage</td><td>—</td><td>'+rates.cell(rates.detPct)+'</td><td>'+rates.cell(rates.lunaPct)+'</td></tr>'+
  '<tr><td>Resolved from the initial plan</td><td>—</td><td>'+rates.cell(rates.detPct)+'</td><td>'+rates.cell(rates.lunaOverall)+'</td></tr>'+
  '</tbody></table></div>'+
  '<p>The deterministic agent is scored against the packed initial independent-route plan. Luna is scored against the deterministic remainder, then against the initial plan. Only the archived Luna run fills this historical table. No model call is made.</p>'+
  live+
  '<p>The ARTCC window scan keeps only intervals where both aircraft are in ZTL ARTCC. The historical table uses the archived ≥ 10,000 ft scan. These rates cannot establish actual separation outcomes.</p>'
}
export function terminalSummary(world){
 const {fleet,review}=world
 const scan=(floor,key)=>fleet.scans['terminal/'+floor+'/'+key]
 const rows=[['ADS-B',scan(0,'real'),scan(10000,'real')],['Initial',fleet.stats.initial,fleet.initialHigh],['En route',fleet.stats.final,fleet.stats.high],['Combined',scan(0,'sim'),scan(10000,'sim')]]
 if(review&&!review.mode)rows.push([title(review),review.scans['terminal/0/sim'],review.scans['terminal/10000/sim']])
 const count=s=>s.count??s.events.length
 const cell=fn=>rows.map(([,a,b])=>'<td>'+fmt(fn(a,b))+'</td>').join('')
 const active=review?.study&&!world.control
 return studySummary(world)+(active?'<details><summary>Archived planner proximity · Original rules</summary>':'')+'<h2>Archived planner proximity · 13 Nov 2026 UTC</h2><div class="scrollTable"><table><tr><th>Terminal proxy</th>'+
  rows.map(([name])=>'<th>'+name+'</th>').join('')+'</tr>'+
  [['All altitudes',count],['Close or closer',s=>s.levels[1]+s.levels[2]],['Under 500 ft',s=>s.levels[2]],
   ['≥ 10,000 ft',(_,s)=>count(s)],['Under 500 ft at ≥ 10,000 ft',(_,s)=>s.levels[2]],
   ['Aircraft-hours',s=>s.seconds/3600],['Per 100 aircraft-hours',s=>count(s)*360000/s.seconds]]
   .map(([k,fn])=>'<tr><td>'+k+'</td>'+cell(fn)+'</tr>').join('')+
  '</table></div><p>Same traffic population including fixed background. Combined includes airport scheduling. '+clean(totals(review))+'. Ground intervals are excluded. These simulated episodes cannot establish actual violations.</p>'+
  (active?'</details>':artccSummary(world))
}

function fallbackTable(flights,counts){
 const fields=new Map()
 for(const {fallback,coverage} of flights){
  if(!fallback)continue
  for(const id of new Set([coverage.from,coverage.to])){
   if(!id||id==='ZTL')continue
   if(!fields.has(id))fields.set(id,{total:0})
   const row=fields.get(id)
   row.total++
   row[fallback]=(row[fallback]||0)+1
  }
 }
 const byVolume=[...fields].sort((a,b)=>b[1].total-a[1].total)
 return '<details><summary>Retained segments by airport and reason</summary><p>A segment appears once at each local endpoint. The reason describes the segment as a whole.</p><div class="scrollTable"><table><tr><th>Airport</th><th>Total</th>'+
  counts.map(([k])=>'<th>'+clean(k)+'</th>').join('')+'</tr>'+byVolume.map(([id,row])=>'<tr><td>'+clean(id)+'</td><td>'+fmt(row.total)+'</td>'+
   counts.map(([k])=>'<td>'+fmt(row[k]||0)+'</td>').join('')+'</tr>').join('')+'</table></div></details>'
}

export function terminalReport(f,world){
 const {fleet}=world,t=fleet.terminal
 if(f){
  $('metricsTitle').textContent=f.call+' · Atlanta Replay'
  $('report').innerHTML=f.parts.map(s=>'<h2>Segment '+s.id+'</h2><p>'+clean(s.fleet.reason?'Recorded background':s.terminal?'Terminal plan':'En-route plan')+' · '+fmt(s.simStats[0])+' NM · '+fmt(s.simStats[1])+' s · '+
   (world.review?.changed.has(s.id)?'Fuel unavailable after review':s.fuel?fmt(s.fuel.kg)+' kg estimated fuel, including '+fmt(s.fuel.ground)+' kg on ground · '+fmt(s.fuel.bounded)+' s at model bounds':'Fuel unavailable')+'</p>'+constraints(s.terminal)+
   (s.fallback?'<p>Airport schedule unavailable · '+clean(s.fallback)+'</p>':'')+
   (s.terminal?.events||[]).map(e=>'<p>'+clean(e.id+' '+operation(e)+' · '+procedure(s.terminal,e)+' · Runway '+e.runway+' · '+wind(e)+' · '+e.roll+' s runway roll · '+stand(e))+'</p>').join('')).join('')+
   '<p>OpenAP estimates assume 80% maximum takeoff mass. Unsupported aircraft have no estimate.</p>'
  $('metricsDialog').showModal()
  return
 }
 const rows=plans(t),fuels=Object.entries(t.fuel).filter(([i])=>!world.review?.changed.has(+i)).map(([,v])=>v),events=t.events
 const counts=Object.entries(Object.groupBy(Object.values(t.fallback),v=>v))
 const group=Object.entries(Object.groupBy(events,e=>e.id)).sort((a,b)=>b[1].length-a[1].length)
 $('daily').innerHTML=terminalSummary(world)+'<h2>Terminal coverage</h2><p>'+fmt(rows.length)+' of '+fmt(rows.length+Object.keys(t.fallback).length)+' eligible segments rescheduled · '+fmt(events.length)+' operations across '+fmt(group.length)+' airports · '+
  fmt(events.filter(e=>e.stand).length)+' modeled taxi routes · '+fmt(events.filter(e=>!e.stand).length)+' runway rolls without taxi · '+fmt(events.reduce((s,e)=>s+e.crossings.length,0))+' runway crossings.</p>'+
  '<p>No airport revision for '+fmt(Object.keys(t.fallback).length)+' attempted segments. '+counts.map(([k,v])=>clean(k)+' '+fmt(v.length)).join(' · ')+'. All recorded background remains fixed. Verified reviews can still adjust eligible airborne paths.</p>'+
  fallbackTable(world.flights,counts)+
  '<p>Surface checks cover modeled motion and available recorded ground tracks. Intersecting strips share occupancy. Taxi maps are incomplete and parking is estimated. Ground encounters are separate from airborne counts.</p>'+
  '<h2>Estimated fuel</h2><p>'+fmt(fuels.reduce((s,f)=>s+f.kg,0))+' kg across '+fmt(fuels.length)+' supported planned segments. Review changes without fresh fuel estimates are excluded. OpenAP uses 80% maximum takeoff mass, forecast wind and bounded interpolation. Taxi uses idle flow. Fuel and parking positions are estimates.</p>'+
  '<div class="scrollTable"><table><tr><th>Airport</th><th>Departures</th><th>Arrivals</th><th>Taxi routes</th><th>Mean taxi (s)</th><th>Holds</th></tr>'+
  group.map(([id,ops])=>{
   const dep=ops.filter(e=>e.dep).length,taxi=ops.filter(e=>e.stand)
   return '<tr><td>'+clean(id)+'</td><td>'+dep+'</td><td>'+(ops.length-dep)+'</td><td>'+taxi.length+'</td><td>'+(taxi.length?fmt(taxi.reduce((n,e)=>n+e.taxi,0)/taxi.length):'—')+'</td><td>'+ops.filter(e=>!e.dep&&e.f.terminal.hold).length+'</td></tr>'
  }).join('')+'</table></div>'
}

export function terminalControls(world,show){
 const t=world.fleet.terminal,rows=plans(t),events=t.events
 const planned=world.flights.filter(f=>f.fleet.path)
 const metrics=[['Independent routes',planned.length],['Recorded background',world.flights.length-planned.length],['Revised for traffic',planned.filter(f=>f.fleet.changed).length],['Runway movements',events.length],['Departures using SID fixes',rows.filter(p=>p.sid).length],['Arrivals using STAR fixes',rows.filter(p=>p.star).length],
  ['Taxi routes',events.filter(e=>e.stand).length],['Arrival holds',rows.filter(p=>p.hold).length],['Metered arrivals',rows.filter(p=>p.meter).length]]
 $('overview').previousElementSibling.textContent='Fleet and airport operations'
 $('overview').innerHTML=metrics.map(([label,n])=>'<div><div class="kpiName">'+label+'</div><div class="kpiValue"><b>'+fmt(n)+'</b></div></div>').join('')
 $('overview').nextElementSibling.textContent='Offline schedule · 13 Nov 2026 UTC. Select a movement to inspect the flight on the airport map.'
 $('monitor').previousElementSibling.textContent='How flights are scheduled'
 $('monitor').textContent='The planner tests routes, timing, speed and altitude against the entire fleet. Published fixes are screened by runway branch and supported constraints. Approaches, climbs and connecting turns are modeled. Wind, traffic, wake category and runway crossings affect slot assignment. Taxi follows available centerlines to estimated parking. The scheduler tries alternate routes and times for opposing traffic and shared junctions. Surface coverage is partial. Open Analytics for coverage and fallback reasons.'
 $('sessionSource').textContent='Atlanta Center · Combined plan'
 $('jump').title='Next modeled runway movement'
 $('featured').textContent='Atlanta arrival'
 $('featured').title='Inspect a modeled Atlanta arrival'
 $('featured').setAttribute('aria-label',$('featured').title)
 $('mapNote').textContent='ZTL ARTCC · 16,000 ft handoff'
 for(const id of ['agentButton','runDetails','trialTab','prevPlan','nextPlan','markKey'])$(id).hidden=true
 $('facility').setAttribute('aria-label','Airport or center')
 $('planList').previousElementSibling.textContent='Runway schedule · UTC'
 const list=$('planList')
 list.insertAdjacentHTML('beforebegin','<div class="row boardFilters"><select id="boardAirport" aria-label="Schedule airport"></select><select id="boardKind" aria-label="Movement"><option value="">All movements</option><option>Arrival</option><option>Departure</option><option>Hold</option><option>Taxi</option></select></div>')
 list.insertAdjacentHTML('afterend','<div class="row pager"><button id="boardBack">Previous</button><span id="boardCount"></span><button id="boardNext">Next</button></div>')
 const field=$('boardAirport'),kind=$('boardKind')
 field.add(new Option('All airports',''))
 for(const id of [...new Set(events.map(e=>e.id))].sort())field.add(new Option(id,id))
 field.value='KATL'
 let page=0
 function render(){
  const matches=events.filter(e=>(!field.value||e.id===field.value)&&(!kind.value||operation(e)===kind.value||
   kind.value==='Hold'&&!e.dep&&e.f.terminal.hold||kind.value==='Taxi'&&e.stand))
  const slice=matches.slice(10*page,10*page+10)
  $('boardBack').disabled=!page
  $('boardNext').disabled=10*(page+1)>=matches.length
  $('boardCount').textContent=matches.length?(page*10+1)+'–'+(page*10+slice.length)+' of '+fmt(matches.length):'0 movements'
  list.innerHTML=slice.map(e=>'<button><time>'+clock(e.at)+'</time><b>'+clean(e.f.call)+'</b><span>'+clean(e.id+' · '+operation(e)+' '+e.runway)+'</span>'+icon('chevron-right')+'</button>').join('')||'<p>No matching movements. Try another airport or operation.</p>'
  Array.from(list.querySelectorAll('button')).forEach((b,i)=>b.onclick=()=>show(slice[i],kind.value))
 }
 field.onchange=kind.onchange=()=>{page=0;render()}
 $('boardNext').onclick=()=>{page++;render()}
 $('boardBack').onclick=()=>{page--;render()}
 render()
 const arrivals=events.filter(e=>e.id==='KATL'&&!e.dep&&e.at>45000&&e.f.terminal.star&&e.stand&&e.taxi>90)
 // Prefer a known origin with recorded coverage through rollout for Split.
 return arrivals.find(e=>e.f.origin[0]!=='?'&&e.f.times[1]>=e.at+e.roll)||arrivals[0]||events[0]
}

export function terminalInfo(f){
 return f.parts.map(s=>{
  if(s.fallback)return '<small class="segmentInfo">No airport revision · '+clean(s.fallback)+'</small>'
  const p=s.terminal
  if(!p)return ''
  const links=p.events.map(e=>'<button data-op="'+s.id+'" data-at="'+e.at+'">'+clean(e.id+' '+(e.dep?'DEP':'ARR')+' '+e.runway)+' · '+clock(e.at)+'</button>'+
   (e.stand?'<button data-op="'+s.id+'" data-at="'+((e.edge+e.at+(e.dep?-1:1)*e.roll)/2)+'">Taxi '+fmt(e.taxi)+' s</button>':'')).join('')
  return '<div class="terminalInfo"><div>'+clean(p.events.map(e=>procedure(p,e)).join(' · '))+' · '+p.wake+' wake</div>'+
   '<small>'+[p.typeModel?'Type profile':'Group profile',s.fuel?fmt(s.fuel.kg)+' kg est. fuel':'Fuel unavailable',p.meter?'Metered +'+p.meter+' s':'',p.delay?'Release +'+p.delay+' s':''].filter(Boolean).join(' · ')+'</small>'+
   '<div class="row">'+links+(p.hold?'<button data-op="'+s.id+'" data-at="'+p.hold.at+'">Hold '+p.hold.seconds+' s</button>':'')+'</div></div>'
 }).join('')
}
