import {comparison} from './comparison.js'
import {results,badge,modeledNames} from './separation-view.js'
import {overlay,monteCarlo,transitionMatrix,listed} from './modes.js'
import {terminalSummary,terminalReport} from './terminal-view.js'
import {title,totals} from './fleet-review-view.js'
import {segmentKey,coverage} from './coverage.js'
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
  $('daily').innerHTML=summary(world)+'<h2>Route coverage</h2><p>'+fmt(world.display.legs.length)+' legs · '+fmt(world.flights.length)+' segments</p><p>'+fmt(plans.length)+' independently routed segments · '+fmt(plans.filter(p=>p.changed).length)+' revised for traffic · '+fmt(world.flights.length-plans.length)+' recorded background segments.</p>'+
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

export function fleetConflicts(world,ui,jump){
 const {flights,fleet}=world
 let cache,loading,revision=0,modeledCache={}
 function update(){
  revision++
  cache=loading=null
  modeledCache={}
  $('alertSource').options[1].text=title(world.review)
  $('conflictReport').replaceChildren()
  list()
 }
 function load(){
  if(loading)return
  const stamp=revision
  const status=s=>{
   if(stamp!==revision)return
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
 $('alertSource').options[1].text=title(world.review)
 $('alertSource').value='sim'
  $('alertRows').closest('table').querySelector('th').textContent='Closest UTC'
 const modeSelect=$('evalMode')
 const kindSelect=$('alertKind')
 function modeledList(key,mode){
  const id=key+'/'+mode
  if(!modeledCache[id])modeledCache[id]=overlay({events:cache[key]},world,key,mode,13)
  return modeledCache[id]
 }
 function modeledOf(e,key,index){
  const mode=modeSelect?.value||'historical'
  if(mode==='historical')return e
  const modeled=modeledList(key,mode).rows[index]
  return {...e,assessment:{...e.assessment,classification:modeled.classification},modeled}
 }
 function showReport(){
  if(!cache?.result)return
  const mode=modeSelect?.value||'historical'
  if(kindSelect)kindSelect.hidden=mode==='historical'
  let extra=''
  if(mode!=='historical'){
   const key=$('alertSource').value
   const modeled=mode==='montecarlo'?monteCarlo(cache.result[key],world,key):overlay(cache.result[key],world,key,mode)
   extra='<h3>Modeled '+mode+'</h3><p>'+(mode==='montecarlo'?clean(modeled.note):'Simulated classification on unchanged trajectories. Historical counts stay in the table above.')+'</p>'
   if(mode!=='montecarlo'){
    extra+='<table><tbody>'+
     '<tr><th>Modeled conflicts</th><td>'+fmt(modeled.roles.conflict)+'</td></tr>'+
     '<tr><th>Unresolved</th><td>'+fmt(modeled.roles.unresolved)+'</td></tr>'+
     '<tr><th>Cleared by modeled rules</th><td>'+fmt(modeled.roles.cleared)+'</td></tr>'+
     '<tr><th>Geometric encounters</th><td>'+fmt(modeled.events)+'</td></tr></tbody></table>'
    extra+='<p>A modeled conflict violates the applicable IFR or VFR rule for the occupied airspace class. Advisory, sequencing, no-obligation and modeled-compliant encounters are cleared. Mixed classes, unverified target resolution, unresolved wake and unsupported tracks stay unresolved. Simulated wake uses type, track and relative altitude; it is not a verified facility assignment. Collision risk remains the 5 NM / 1,000 ft geometric screen.</p>'
   }
   const counts=mode==='montecarlo'?modeled.distribution:modeled.counts
   extra+='<table><tbody>'+Object.entries(counts).map(([k,v])=>'<tr><th>'+clean(modeledNames[k]||k)+'</th><td>'+(typeof v==='object'?('median '+fmt(v.median)+' · '+fmt(v.min)+'–'+fmt(v.max)):fmt(v))+'</td></tr>').join('')+'</tbody></table>'
   if(mode!=='montecarlo')extra+='<details><summary>Historical to modeled transitions</summary><p>'+clean(JSON.stringify(transitionMatrix(cache.result[key],modeled)))+'</p></details>'
  }
  $('conflictReport').innerHTML=results(cache.result,world)+extra+'<details><summary>Archived planner comparison</summary>'+summary(world)+'</details>'
 }
 $('alerts').querySelector('.pager').firstChild.textContent='Continuous episodes'
 function list(){
  if(ui.page!=='conflicts')return
  if(!cache)return load()
  const key=$('alertSource').value
  const mode=modeSelect?.value||'historical'
  const kind=mode==='historical'?'all':(kindSelect?.value||'open')
  const query=$('alertQuery').value.toUpperCase().trim(),type=$('alertType').value
  const modeled=mode==='historical'?null:modeledList(key,mode)
  const hits=[]
  cache[key].forEach((e,i)=>{
   if(group.value&&(group.value==='fixed')!==e.ids.every(id=>!!flights[id].fleet.reason))return
   if(type&&type!==(e.ids.some(id=>sample(flights[id][key],e.t)?.[3]<10000)?'low':'high'))return
   if(!e.ids.some(id=>flights[id].search.includes(query)))return
   if(modeled&&!listed(modeled.rows[i].classification,kind))return
   hits.push({e,i})
  })
  const pages=Math.max(1,Math.ceil(hits.length/50))
  page=Math.min(page,pages-1)
  const rows=hits.slice(page*50,page*50+50)
  $('alertRows').innerHTML=rows.map(({e,i})=>{
   const shown=modeledOf(e,key,i)
   return '<tr><td><button>'+clock(e.t)+'</button></td><td>'+e.ids.map(id=>clean(flights[id].call)).join(' / ')+
   '</td><td>'+badge(shown)+'</td><td>'+e.horizontal.toFixed(2)+'</td><td>'+fmt(e.verticalFt)+'</td><td>'+fmt(e.duration)+'</td></tr>'
  }).join('')||
    '<tr><td colspan="6" class="empty">No matches. Change the conflict definition, altitude or callsign filter.</td></tr>'
  $('alertRows').onclick=ev=>{
   const hit=rows[ev.target.closest('tr')?.sectionRowIndex]
   if(hit)jump(hit.e,key)
  }
  $('alertRows').closest('.tableWrap').scrollTop=0
  const geometric=cache[key].length
  const label=mode==='historical'?fmt(hits.length)+' episodes':
   kind==='all'?fmt(hits.length)+' geometric encounters':
   kind==='conflict'?fmt(hits.length)+' modeled conflicts':
   kind==='unresolved'?fmt(hits.length)+' unresolved':
   kind==='cleared'?fmt(hits.length)+' cleared by modeled rules':
   fmt(hits.length)+' conflicts and unresolved'
  put($('alertCount'),label+(mode==='historical'?'':' · '+fmt(geometric)+' geometric'))
  put($('alertPage'),(page+1)+' / '+pages)
  $('alertPrev').disabled=!page;$('alertNext').disabled=page+1>=pages
  $('alerts').querySelector('.pager').firstChild.textContent=mode==='historical'?'Continuous episodes':'Rule-based '+kind
 }
 for(const id of ['alertSource','alertType','alertQuery','pairGroup','evalMode','alertKind'])if($(id))$(id).oninput=()=>{page=0;showReport();list()}
 $('alertPrev').onclick=()=>{page--;list()}
 $('alertNext').onclick=()=>{page++;list()}
 return {list,update}
}
