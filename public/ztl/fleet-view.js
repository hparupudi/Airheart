import {benchmarkControls} from './center-view.js'
import {controlPanel} from './sector-control-view.js'
import {runSectors,sectorReport} from './sector-view.js'
import {comparison} from './comparison.js'
import {results,badge} from './separation-view.js'
import {listed} from './modes.js'
import {terminalSummary,terminalReport,artccSummary} from './terminal-view.js'
import {title,totals} from './fleet-review-view.js'
import {segmentKey,coverage} from './coverage.js'
import {enroutePair} from './artcc.js'
import {clock,pos,sample} from './sample.js'
import {distance} from '../engine.js'
import {$,clean,fmt,put} from '../workspace.js'

export function metrics(path){
 let miles=0,surface=0
 for(let i=1;i<path.length;i++){
  const p=path[i-1],q=path[i]
  miles+=distance(pos(p),pos(q))
  if(p[3]==null&&q[3]==null)surface+=q[0]-p[0]
 }
 return [+miles.toFixed(1),Math.round(path.at(-1)[0]-path[0][0]),Math.round(surface),null]
}
export function applyFleet(flights,log,airports,ring,archive,fleet){
 if(fleet.version!==1||fleet.entries.length!==flights.length)throw Error('Fleet build mismatch')
 const evidence={...archive,military:new Set(archive.military)}
 log.length=0
 for(const f of flights){
  const plan=fleet.entries[f.id]
  if(plan.key!==segmentKey(f))throw Error('Fleet segment mismatch')
  f.sim=f.real
  f.coverage=coverage(f,{airports,ring},evidence)
  f.fleet=plan
  f.realStats=metrics(f.real)
  f.route=plan.route||[]
  f.sim=plan.path||f.real
  f.simSource=plan.path?'model':'archive'
  f.simStats=plan.path?metrics(f.sim):f.realStats
  f.times[2]=f.sim[0][0];f.times[3]=f.sim.at(-1)[0]
  if(plan.reason)continue
  const via=f.route.map(r=>r[4]+' '+r[1]).join(' → ')||'Direct'
  const action=plan.changed?'Revised for traffic':'Initial plan retained'
  const message=action+' · '+via+' · Peak '+fmt(Math.max(...f.sim.map(r=>r[3])))+' ft'+
   (plan.delay?' · Departure +'+plan.delay+' s':'')+(plan.speed!==1?' · '+Math.round(plan.speed*100)+'% nominal speed':'')
  log.push([f.times[2],f.id,'Planner','ZTL',message])
 }
 log.sort((a,b)=>a[0]-b[0])
}

function summary(world){
 if(world.fleet.terminal)return terminalSummary(world)
 const {fleet,review}=world,{real,initial,final,high}=fleet.stats
 const summary=scan=>scan&&({count:scan.events.length,levels:scan.levels,seconds:scan.seconds,
  background:scan.events.filter(e=>e.ids.every(i=>fleet.entries[i].reason)).length})
 const reviewColumns=floor=>['luna','mock'].filter(k=>k==='luna'||review?.provider==='mock').map(k=>k===review?.provider?summary(review.scans['terminal/'+floor+'/sim']):null)
 const all=[real,initial,final,...reviewColumns(0)]
 const upper=[summary(fleet.scans['terminal/10000/real']),fleet.initialHigh,high,...reviewColumns(10000)]
 const row=(name,fn,cols=all)=>'<tr><td>'+name+'</td>'+cols.map(s=>'<td>'+(s?fmt(fn(s)):'—')+'</td>').join('')+'</tr>'
 return '<h2>Airborne proximity · full day</h2><p>'+totals(review)+'</p><div class="scrollTable"><table><thead><tr><th>Terminal proxy</th><th>ADS-B</th><th>Initial</th><th>Deterministic</th><th>Luna</th>'+(review?.provider==='mock'?'<th>Mock only</th>':'')+'</tr></thead><tbody>'+
  row('All altitudes',s=>s.count)+row('Close or closer',s=>s.levels[1]+s.levels[2])+row('Under 500 ft',s=>s.levels[2])+
  row('Background pairs',s=>s.background)+row('Aircraft-hours',s=>s.seconds/3600)+
  row('Per 100 aircraft-hours',s=>s.count*360000/s.seconds)+
  row('≥ 10,000 ft',s=>s.count,upper)+row('Under 500 ft at ≥ 10,000 ft',s=>s.levels[2],upper)+
  '</tbody></table></div><p>Initial and optimized plans use the same demand and recorded background. Both members of a background pair are fixed. All counts include these pairs. Filters affect the map and roster only.</p>'+
  '<p>Full tracks, 13 Nov 2026 UTC. The continuous terminal proxy checks simultaneous vertical and horizontal proximity, including below 10,000 ft. Ground movements are outside this model. These flags cannot establish actual separation violations or rank controllers.</p>'
}
export function fleetReport(f,world){
 if(world.fleet.terminal)return terminalReport(f,world)
 if(!f){
  const plans=world.fleet.entries.filter(p=>p.path)
  $('daily').innerHTML=summary(world)+artccSummary(world)+'<h2>Route coverage</h2><p>'+fmt(world.display.legs.length)+' legs · '+fmt(world.flights.length)+' segments</p><p>'+fmt(plans.length)+' independently routed segments · '+fmt(plans.filter(p=>p.changed).length)+' revised for traffic · '+fmt(world.flights.length-plans.length)+' recorded background segments.</p>'+
   '<p>Routes use FAA fixes, navaids, published airway links and modeled direct legs. Nominal aircraft profiles and forecast winds determine timing. Airport reference points approximate flight endpoints. Airway labels require compatible modeled altitudes. Airport procedures, taxi and fuel are not modeled.</p>'
  return
 }
 $('metricsTitle').textContent=f.call+' · Fleet Plan'
 $('report').innerHTML='<p>'+clean(f.fleet.reason?'Recorded background · '+f.fleet.reason:'Independent route · '+(f.fleet.changed?'revised for traffic':'initial plan retained'))+'</p>'+
  '<table><tr><th>Segment</th><th>Recorded</th><th>Fleet</th></tr>'+
  ['Distance (NM)','Elapsed (s)'].map((label,i)=>'<tr><td>'+label+'</td><td>'+f.realStats[i]+'</td><td>'+f.simStats[i]+'</td></tr>').join('')+
  '</table><p>Recorded segments may include ground time. New plans span only airborne travel. Differences are not measured savings.</p>'
 $('metricsDialog').showModal()
}
export function fleetControls(world,ui,show){
 const {flights,fleet}=world,{initial,final}=fleet.stats
 const plans=flights.filter(f=>f.fleet.path),revised=plans.filter(f=>f.fleet.changed)
 const examples=revised.filter(f=>f.fleet.route.length&&f.coverage.complete)
  .sort((a,b)=>Math.abs(a.times[2]-45000)-Math.abs(b.times[2]-45000)).slice(0,16)
 const row=(name,value)=>'<div><div class="kpiName">'+name+'</div><div class="kpiValue"><b>'+value+'</b></div></div>'
 $('overview').previousElementSibling.textContent='Fleet overview'
 $('overview').innerHTML=row('Independent routes',fmt(plans.length))+row('Recorded background',fmt(flights.length-plans.length))+
  row('Revised for traffic',fmt(revised.length))+row('Airborne episodes · initial → optimized',fmt(initial.count)+' → '+fmt(final.count))+
  row('Segments with departure delay',fmt(plans.filter(f=>f.fleet.delay).length))
 $('overview').nextElementSibling.textContent='Offline fleet optimization · 13 Nov 2026 UTC. Review all remaining airborne episodes in Conflicts.'
 $('monitor').previousElementSibling.textContent='Fleet planning method'
 $('monitor').textContent='The planner tests route, altitude, speed and departure-time changes against the entire day. Special operations, incomplete tracks and infeasible plans remain as recorded traffic.'
 $('planList').previousElementSibling.textContent='Example revisions near midday UTC'
 $('planList').innerHTML=examples.map(f=>'<button><time>'+clock(f.times[2])+'</time><b>'+clean(f.call)+'</b><span>'+clean(f.coverage.label)+'</span>↗</button>').join('')
 Array.from($('planList').children).forEach((button,i)=>button.onclick=()=>show(examples[i]))
 for(const id of ['agentButton','runDetails','trialTab','prevPlan','nextPlan','markKey'])$(id).hidden=true
 $('instructions').textContent='Deterministic plans'
 $('facility').hidden=true
 $('kind').hidden=true
 $('kind').replaceChildren(new Option('Fleet planner',''))
 $('verdict').add(new Option('Skipped','skipped'),$('verdict').querySelector('[value=all]'))
 $('featured').textContent='Example route'
 $('featured').setAttribute('aria-label','Show example fleet route')
 $('featured').title='Show example fleet route'
 $('sessionSource').textContent='Atlanta Center · Fleet Plan'
 ui.connected(true)
 return examples.find(f=>f.route.some(r=>r[4]!=='DCT'))||examples[0]||plans[0]
}

export function fleetConflicts(world,ui,jump,refresh){
 const prediction=controlPanel(world,refresh,jump)
 const benchmark=benchmarkControls(world,ui)
 const {flights}=world
 let cache,loading,revision=0,modeledCache={}
 function update(){
  revision++
  benchmark.reset()
  prediction.clear()
  pending=null
  page=0
  cache=loading=null
  modeledCache={}
  $('alertSource').options[1].text='Sector replay · '+title(world.review)+(world.control?' · predictive':'')
  $('conflictReport').replaceChildren()
  $('conflictReport').onclick=null
  list()
 }
 function load(){
  if(loading){
   $('alertRows').onclick=null
   $('alertRows').innerHTML='<tr><td colspan="6">Computing full-day encounters locally…</td></tr>'
   return
  }
  const stamp=revision
  const status=s=>{
   if(stamp!==revision||$('alertSource').value==='study')return
   $('alertRows').onclick=null
   $('alertCount').textContent=s
   $('alertRows').innerHTML='<tr><td colspan="6">Computing full-day encounters locally…</td></tr>'
  }
  loading=comparison(world,status).then(result=>{
   if(stamp!==revision)return
   cache={}
   modeledCache={}
   for(const key of ['real','sim'])cache[key]=[...result[key].events,...result[key].additional].sort((a,b)=>a.t-b.t)
   cache.result=result
   showReport()
   list()
  }).catch(()=>{
   if(stamp!==revision)return
   loading=null
   if($('alertSource').value==='study')return
   $('alertCount').textContent='Scan unavailable'
   $('alertRows').innerHTML='<tr><td colspan="6"><button>Retry scan</button></td></tr>'
   $('alertRows').querySelector('button').onclick=load
  })
 }
 let page=0
 const group=document.createElement('select')
 group.id='pairGroup'
 group.setAttribute('aria-label','Pair participation')
 group.add(new Option('All pairs',''))
 group.add(new Option('Includes a plan','planned'))
 group.add(new Option('Background only','fixed'))
 $('alertType').after(group)
 $('alertQuery').style.width='178px'
 $('alertType').replaceChildren(new Option('All altitudes',''),new Option('Below 10,000 ft at closest point','low'),new Option('Both ≥ 10,000 ft at closest point','high'))
 $('alertSource').options[1].text='Sector replay · '+title(world.review)+(world.control?' · predictive':'')
 $('alertSource').value='sim'
  $('alertRows').closest('table').querySelector('th').textContent='Closest UTC'
 const kindSelect=$('alertKind')
 kindSelect.hidden=false
 let pending=null
 function waiting(key){
  if(modeledCache[key])return false
  if(pending?.key===key&&pending.stamp===revision)return true
  const task=pending={key,stamp:revision}
  const current=()=>task===pending&&revision===task.stamp&&$('alertSource').value===key
  $('alertRows').onclick=null
  $('alertRows').innerHTML='<tr><td colspan="6">Computing sector replay…</td></tr>'
  $('conflictReport').textContent='Coordinating positions and checking terminal procedures…'
  $('alertCount').textContent='Preparing sector replay…'
  $('alertPrev').disabled=$('alertNext').disabled=true
  setTimeout(async()=>{
   try{
    if(!current())return
    const result=await runSectors(cache[key],world,key,current)
    if(!result||!current())return
    modeledCache[key]=result
    showReport()
    list()
   }catch(error){
    if(!current())return
    console.error(error)
    $('alertCount').textContent='Sector replay unavailable'
    $('alertRows').innerHTML='<tr><td colspan="6"><button>Retry sector replay</button></td></tr>'
    $('alertRows').querySelector('button').onclick=()=>list()
    $('conflictReport').textContent='Retry to recompute controller assignments.'
   }finally{if(pending===task)pending=null}
  },0)
  return true
 }
 function showReport(){
  if(!cache?.result||$('alertSource').value==='study')return
  const key=$('alertSource').value
  if(waiting(key))return
  prediction.display(key,modeledCache[key])
  $('conflictReport').innerHTML=sectorReport(modeledCache[key])+results(cache.result,world)
 }
 function list(){
  if(ui.page!=='conflicts')return
  if($('alertSource').value==='study'){
   page=benchmark.render(page,jump)
   return
  }
  if(!cache)return load()
  const key=$('alertSource').value
  if(waiting(key))return
  const kind=kindSelect.value
  const query=$('alertQuery').value.toUpperCase().trim(),type=$('alertType').value
  const modeled=modeledCache[key]
  const hits=[]
  cache[key].forEach((e,i)=>{
   if(!enroutePair(e,flights,key))return
   if(group.value&&(group.value==='fixed')!==e.ids.every(id=>!!flights[id].fleet.reason))return
   if(type&&type!==(e.ids.some(id=>sample(flights[id][key],e.t)?.[3]<10000)?'low':'high'))return
   if(!e.ids.some(id=>flights[id].search.includes(query)))return
   const row=modeled.rows[i]
   if(kind==='flagged'){
    if(row.classification!=='INSUFFICIENT_TELEMETRY'||row.rawClassification!=='MODELED_SHORTFALL')return
   }else if(!listed(row.classification,kind))return
   hits.push({e,i})
  })
  const pages=Math.max(1,Math.ceil(hits.length/50))
  page=Math.min(page,pages-1)
  const rows=hits.slice(page*50,page*50+50)
  $('alertRows').innerHTML=rows.map(({e,i})=>{
   return '<tr><td><button>'+clock(e.t)+'</button></td><td>'+e.ids.map(id=>clean(flights[id].call)).join(' / ')+
   '</td><td>'+badge({assessment:modeled.rows[i]})+'</td><td>'+e.horizontal.toFixed(2)+'</td><td>'+fmt(e.verticalFt)+'</td><td>'+fmt(e.duration)+'</td></tr>'
  }).join('')||
    '<tr><td colspan="6" class="empty">No ZTL ARTCC conflicts match. Change the conflict definition or callsign filter.</td></tr>'
  $('alertRows').onclick=ev=>{
   const hit=rows[ev.target.closest('tr')?.sectionRowIndex]
   if(hit)jump({...hit.e,sectorResult:modeled.rows[hit.i]},key)
  }
  $('alertRows').closest('.tableWrap').scrollTop=0
  const geometric=cache[key].filter(e=>enroutePair(e,flights,key)).length
  const label=kind==='all'?fmt(hits.length)+' geometric encounters':
   kind==='conflict'?fmt(hits.length)+' supported modeled conflicts':
   kind==='flagged'?fmt(hits.length)+' unsupported flags':
   kind==='unresolved'?fmt(hits.length)+' telemetry reviews':
   kind==='cleared'?fmt(hits.length)+' cleared by modeled rules':
   fmt(hits.length)+' conflicts and reviews'
  put($('alertCount'),label+' · '+fmt(geometric)+' geometric')
  put($('alertPage'),(page+1)+' / '+pages)
  $('alertPrev').disabled=!page;$('alertNext').disabled=page+1>=pages
  $('alerts').querySelector('.pager').firstChild.textContent='Sector replay'
 }
 for(const id of ['alertSource','alertType','alertQuery','pairGroup','alertKind','studyScope','studyKind'])$(id).oninput=()=>{
  page=0
  if(id==='alertSource'){
   benchmark.toggle()
   $('conflictReport').replaceChildren()
   $('conflictReport').onclick=null
   pending=null
   prediction.clear()
   showReport()
  }
  list()
 }
 $('alertPrev').onclick=()=>{page--;list()}
 $('alertNext').onclick=()=>{page++;list()}
 return {list,update,resetControl:prediction.reset}
}
