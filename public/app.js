import {minima,insideLimits} from './ztl/separation.js'
import {playbackControl} from './ztl/pace.js'
import {compare} from './observed.js'
import {Outcomes} from './outcomes.js'
import {step,distance,point,course,actionText,scan,incursions,evaluate,move} from './engine.js'
import {createScenario} from './scenario.js'
import {setupMap} from './map.js'

import {workspace,trafficTable,$,put} from './workspace.js'
const ui=workspace(true)
const playback=playbackControl('national')
playback.bind($('rate'))
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icon=name=>'<svg class="icon" aria-hidden="true"><use href="/icons.svg#'+name+'"/></svg>'

const utc=t=>new Date(t*1000).toISOString().slice(11,19)
const duration=s=>utc(Math.max(0,Math.round(s)))
const fmt=v=>Math.round(v).toLocaleString('en-US')
const degree=v=>String(Math.round(v)%360).padStart(3,'0')+'°'
const kv=items=>'<div class="kv">'+items.map(([k,v])=>'<div><small>'+k+'</small>'+esc(v)+'</div>').join('')+'</div>'
const api=async(name,args={})=>{
  const r=await fetch('/api/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)})
  const info=await r.json()
  if(info.error)throw Error(info.error)
  return info
}
const data={},state={split:true}
let live,view,running=false,dialogMode,opened,agentKey='',status={},toastTimer,pollTimer,reviewing=false
const dialog=$('dialog'),content=$('content')
const roster=trafficTable({getFlights:()=>state.flights,selected:()=>state.selected,choose,getState:f=>
 [f.arrived?'Arrived':f.stationary?'Incomplete':'Airborne',fmt(f.alt),fmt(f.gs),degree(f.track)]})
let latestForecast
function conflicts(){
 if(latestForecast===state.pairs){
  state.pairs.forEach((p,i)=>put($('pairs').rows[i].cells[3],duration(p.seconds-state.t+state.scanned)))
  return
 }
 latestForecast=state.pairs
 const body=$('pairs')
 body.innerHTML=state.pairs.map(p=>'<tr><td><button>'+esc(p.a.call)+' / '+esc(p.b.call)+'</button></td><td>'+esc(p.center.id)+'</td><td>'+esc(p.center.region)+'</td><td>'+duration(p.seconds-state.t+state.scanned)+'</td><td>'+p.nm.toFixed(2)+'</td><td>'+fmt(p.vertical)+'</td></tr>').join('')||'<tr><td colspan="6" class="empty">No conflicts predicted in the next eight minutes. Advance the simulation to check later traffic.</td></tr>'
 body.onclick=e=>{
  const p=state.pairs[e.target.closest('tr')?.sectionRowIndex]
  if(!p)return
  play(false)
  for(const id of ['filter','center','region'])$(id).value=''
  choose(p.a);opened=p.key;ui.go('atc')
 }
 const report=state.outcomes.report(state.t,state.flights)
 $('pastPairs').innerHTML='<h2>Pair history</h2>'+ (report.rows.map(r=>'<p>'+esc(r.calls.join(' / '))+' · '+esc(r.status)+'</p>').join('')||'<p>No encounters recorded in this run.</p>')
}
function refreshPage(){
 if(!ui.page)return
 if(ui.page==='traffic')roster()
 if(ui.page==='conflicts')conflicts()
 if(ui.page==='simulation'){
  put($('scenarioName'),live?'FlightAware snapshot':'November 13, 2026 replay')
  put($('activity'),state.pairs.length+' predicted conflicts · '+state.log.length+' instructions applied')
 }
 if(ui.page==='analytics'&&(!running||!$('analysis').children.length))metrics()
}
function toast(message){
  clearTimeout(toastTimer);$('toast').textContent=message;$('toast').hidden=false
  toastTimer=setTimeout(()=>$('toast').hidden=true,4000)
}
function modal(name,title,html){
  dialogMode=name;dialog.querySelector('h2').textContent=title;content.innerHTML=html
  if(!dialog.open)dialog.showModal()
}
$('close').onclick=()=>dialog.close()
dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
dialog.onclose=()=>{dialogMode='';content.replaceChildren()}
function choose(f){
  state.selected=f
  if(ui.page==='traffic')roster()
  card();view?.draw()
}
function card(){
  const f=state.selected,el=$('plane')
  put($('focusCall'),f?'Selected  '+f.call:'')
  if(!['airspace','atc','traffic'].includes(ui.page))return
  if(ui.page==='airspace')comparisonCard(f)
  $('noPlane').hidden=!!f
  if(!f)$('flightContext').replaceChildren()
  el.hidden=!f
  if(!f)return
  if(el.dataset.id===f.id&&el.querySelector('.values')){
    const elements=el.querySelectorAll('.values div')
    elements[0].childNodes[1].nodeValue=fmt(f.alt)+' '
    elements[1].childNodes[1].nodeValue=degree(f.heading)
    elements[2].childNodes[1].nodeValue=fmt(f.gs)+' '
    el.querySelector('.pair small').textContent=f.arrived?'Arrived':f.stationary?'Incomplete':f.source
    return
  }
  el.dataset.id=f.id
  $('flightContext').innerHTML='<h3>Modeled route</h3><p>'+esc(f.path.map(p=>p[0]).join(' › ')||'No published fixes')+'</p><button id="onMap">Center on map</button>'
  $('onMap').onclick=()=>{ui.go('airspace');view.focus(f,5)}
  el.innerHTML='<div class="row">'+icon('plane')+'<strong>'+esc(f.call)+'</strong><span class="tag">'+esc(f.type)+'</span><button id="unselect" title="Deselect aircraft">'+icon('x')+'</button></div>'+
    '<div class="pair">'+esc(f.origin||'—')+icon('arrow-right')+esc(f.dest||'—')+'<small>'+esc(f.arrived?'Arrived':f.stationary?'Incomplete':f.source)+'</small></div>'+
    '<div class="values"><div><small>Altitude</small>'+fmt(f.alt)+' <span>ft</span></div><div><small>Heading</small>'+degree(f.heading)+'</div><div><small>Groundspeed</small>'+fmt(f.gs)+' <span>kt</span></div></div>'+
    '<button id="detail">Flight details '+icon('chevron-right')+'</button>'
  $('unselect').onclick=()=>choose(null)
  $('detail').onclick=()=>details(f)
}
function eta(f){
  if(f.arrived)return f.arrived
  if(f.incomplete||!f.path.length)return null
  let a=f,seconds=0
  for(const p of f.path.slice(f.k)){
    const b=point(p),h=course(a,b)*Math.PI/180,tail=f.wind[0]*Math.sin(h)+f.wind[1]*Math.cos(h)
    seconds+=distance(a,b)*3600/Math.max(40,(p[4]||f.tas)+tail)
    a=b
  }
  return state.t+seconds
}
function details(f){
  const model=data.models[f.type],end=eta(f),remaining=f.path.slice(f.k)
  const stamp=t=>t?utc(t)+' UTC':'Unavailable'
  modal('details',f.call+' · Flight details',
    comparisonDetails(f)+'<h3>'+esc(f.origin||'Unknown')+' → '+esc(f.dest||'Unknown')+' · '+esc(f.type)+'</h3><p>'+esc(f.source)+' · '+esc(model?.name||'No exact engine model')+'</p>'+
    kv([['Altitude',fmt(f.alt)+' ft'],['Heading / track',degree(f.heading)+' / '+degree(f.track)],['Groundspeed / TAS',fmt(f.gs)+' / '+fmt(f.tas)+' kt'],['Vertical speed',fmt(f.vs)+' ft/min'],['Fuel consumed',model?fmt(f.burn)+' kg'+(f.gap?' (partial)':''):'Unavailable'],['Fuel flow',f.flow!=null?fmt(f.flow*3600)+' kg/h':'Unavailable'],['Engine',model?(model.count||'?')+' × '+model.engine:'Unavailable'],['Modeled fuel left',model?fmt(f.mass-f.dry)+' kg':'Unavailable'],['Wind east / north',f.wind.map(Math.round).join(' / ')+' kt'],['Next waypoint',remaining[0]?.[0]||'—'],['Target arrival',stamp(f.target)],['Arrival estimate',stamp(end)]])+
    (f.observed?'<p>Position report '+esc(f.observed)+' · Filed level '+(f.filedAltitude?fmt(f.filedAltitude)+' ft':'unknown')+' · Filed speed '+(f.filedSpeed||'unknown')+' kt</p>':'')+
    (f.route?'<h3>Filed route</h3><code>'+esc(f.route)+'</code>':'')+
    (f.exhausted?'<p class="note">Estimated fuel exhausted. Motion continues for analysis only.</p>':'')+(f.missedFixes.length?'<p class="note">Missed fixes · '+esc(f.missedFixes.map(m=>m.name).join(', '))+'</p>':'')+'<h3>Modeled path · '+f.path.length+' points</h3><code>'+esc(f.path.map(p=>(p[5]?p[5]+' ':'')+p[0]).join(' → ')||'Position only. No published fixes. Projecting motion for eight minutes.')+'</code>'+
    '<p>Estimated mass, nominal engine and wind. Fuel burn excludes unmodeled intervals. ETA uses current wind and planned leg speeds.</p><div class="buttons"><button class="secondary" id="locate">Center aircraft</button><button class="secondary" id="routeView">View route</button></div>')
  $('locate').onclick=()=>{dialog.close();ui.go('airspace');choose(f);view.focus(f,6)}
  $('routeView').onclick=()=>{dialog.close();ui.go('airspace');choose(f);$('recenter').click();view.reveal(f)}
}
function updateStats(){
  const s=state
  put($('time'),utc(s.t)+' UTC')
  put($('elapsed'),'+'+duration(s.t-s.start))
  refreshPage()
  if(ui.page!=='simulation')return
  const m=evaluate(s.flights,s.t)
  let scheduled=0,onTime=0
  for(const f of s.flights)if(f.target){const at=eta(f);if(at){scheduled++;if(at<=f.target+900)onTime++}}
  const c=s.comparison
  const stats=s.split?[
    ['plane','Matched flights',s.flights.length,'blue'],
    ['radio','Airborne in both',c.paired,'green'],
    ['route','Mean position gap',metric(c.meanNM,'NM',1),'blue'],
    ['arrow-up-down','Mean altitude gap',metric(c.meanAltitude,'ft'),'purple'],
    ['gauge','Mean speed gap',metric(c.meanSpeed,'kt'),'amber']
  ]:[
    ['plane','Aircraft',s.flights.length-m.arrived,'blue'],
    ['triangle-alert','Conflicts',s.pairs.length,'amber'],
    ['clock-3','On-time forecast',scheduled?Math.round(onTime*100/scheduled)+'%':'—','green'],
    ['shield-alert',live?'TFR overlaps':'Proximity pairs',live?s.violations.size:s.losses.size,'#ff8797'],
    ['fuel','Fuel burned',m.covered||m.burn?(m.burn>=1000?(m.burn/1000).toFixed(1)+'<small> t</small>':fmt(m.burn)+'<small> kg</small>'):'—','purple']
  ]
  const statsKey=live?'snapshot':s.split?'comparison':'simulation'
  if($('stats').dataset.mode===statsKey){
    $('stats').querySelectorAll('strong').forEach((el,i)=>{
      const value=String(stats[i][2])
      if(el.innerHTML!==value)el.innerHTML=value
    })
    return
  }
  $('stats').dataset.mode=statsKey
  $('stats').innerHTML=stats.map(([ico,label,value,color])=>'<button class="stat" style="--color:'+(color[0]==='#'?color:'var(--'+color+')')+'"><div>'+icon(ico)+label+'</div><strong>'+value+'</strong></button>').join('')

}
function metrics(){

  const s=state,m=evaluate(s.flights,s.t)
  const report=s.outcomes.report(s.t,s.flights),ai=report.aiApplied
  const percent=n=>n==null?'—':n.toFixed(1)+'%'
  $('analysis').innerHTML=comparisonDetails()+'<h3>Conflict outcomes · all traffic</h3>'+kv([
    ['Conflicts detected',report.detected],['Cleared forecast',report.resolved],
    ['Unresolved · separation lost',report.unresolved],['Missed conflicts',report.missed],
    ['New conflicts from AI · estimated',report.aiIntroduced],['Resolution success rate',percent(report.successRate)]])+
    '<p>'+report.pending+' pending · '+report.incomplete+' incomplete · '+report.initial+' already in conflict at start. Each pair counts once per run. A detected pair is resolved after eight minutes without separation loss and with no remaining alert, or at arrival. A missed conflict is a loss without prior warning. The rate uses resolved and unresolved pairs only.</p>'+
    '<h3>OpenAI performance</h3>'+kv([
    ['Pairs reviewed',report.aiReviewed],['Conflicts identified',report.aiDetected],
    ['Missed among reviewed',report.aiMissed],['AI maneuvers applied · pairs',ai.detected],
    ['Resolved / unresolved',ai.resolved+' / '+ai.unresolved],['AI resolution rate',ai.detected?percent(ai.successRate):'No actions']])+
    '<p>'+ai.pending+' AI outcomes pending. Only reviewed pairs can count as AI misses. A new conflict is attributed to AI when the pair first triggers during an applied AI maneuver and the parallel forecast without it stays clear. This is an estimate.</p>'+
    '<details><summary>Pair history</summary>'+report.rows.map(r=>'<p>'+esc(r.calls.join(' / '))+' · '+r.status+' · '+esc(r.actions.map(a=>a.by).join(', ')||'No action')+(r.aiIntroduced?' · AI introduced':'')+'</p>').join('')+'</details><hr><h3>Fleet and airspace</h3>'+kv([
    ['Missed route fixes',s.flights.reduce((n,f)=>n+f.missedFixes.length,0)],
    ['Aircraft in scenario',s.flights.length],['Predicted conflicts',s.pairs.length],['Proximity pairs',s.losses.size],['Instructions applied',s.log.length],
    ['Arrivals',m.arrived],['Incomplete endpoints',s.flights.filter(f=>f.stationary).length],['Fuel exhausted',s.flights.filter(f=>f.exhausted).length],['On-time arrival rate',m.total?Math.round(100*m.onTime/m.total)+'% ('+m.onTime+'/'+m.total+')':'No timed arrivals'],
    ['Possible TFR overlaps',live?s.violations.size:'No historical feed'],['Fuel burned',fmt(m.burn)+' kg'],['Full fuel coverage',m.covered+' / '+s.flights.length],['Elapsed time',duration(s.t-s.start)]])+
    '<p>On time means arriving within 15 minutes of the target or earlier. The forecast includes en route aircraft. The realized rate uses completed flights with targets only.</p><p>'+
    (live?'Targets are scheduled runway arrivals where available. TFR overlap uses horizontal footprints only. Activation times, exceptions and altitude limits are unknown.':'Replay targets use planned durations before departure delays. Fuel totals include modeled burn before the replay snapshot.')+
    '</p><p>Proximity pairs count distinct pairs sampled every two seconds. Airspace entries count distinct aircraft and zone combinations. The eight-minute forecast uses 5 NM (10 from FL600) and 1,000 ft, increasing to 2,000 ft above FL410.</p>'+
    (s.violations.size?'<details><summary>Airspace entry records</summary><code>'+esc([...s.violations].join(' · '))+'</code></details><br>':'')+
    '<button id="download" class="secondary">'+icon('download')+'Export run</button>'
  $('download').onclick=()=>{
    const a=document.createElement('a');a.download='airheart-run.json'
    a.href=URL.createObjectURL(new Blob([JSON.stringify({source:live?'FlightAware':'November 13 replay and adsb.lol',time:s.t,metrics:{...m,conflicts:report,comparison:s.comparison},violations:[...s.violations],losses:[...s.losses],log:s.log,flights:s.flights.map(({guides,past,trail,...rest})=>rest)})],{type:'application/json'}))
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
  }
}
function filtered(){
  const match=id=>$(id).value
  return state.pairs.filter(p=>(!match('center')||p.center.type===match('center'))&&(!match('region')||p.center.region===match('region'))&&
    (p.a.call+' '+p.b.call).toLowerCase().includes(match('filter').trim().toLowerCase()))
}
const glyphs={heading:['corner-up-right','purple'],altitude:['arrow-up-right','blue'],speed:['gauge','green'],none:['triangle-alert','amber']}
function feed(){
  if(ui.page!=='atc')return
  const list=filtered()
  $('count').textContent=list.length
  $('mode').textContent=state.pairs.some(p=>p.ai)?'OpenAI reviewed':'Local planner'
  $('feed').innerHTML=list.map(p=>{
    const o=p.choices[p.index||0],open=p.key===opened
    const [shape,color]=glyphs[o?.kind||'none']
    const desc=actionText(o)
    return '<div class="entry '+(open?'open':'')+'"><button class="summary" aria-expanded="'+open+'"><div class="glyph" style="--color:var(--'+color+')">'+icon(o?.kind==='altitude'&&!o.up?'arrow-down-right':shape)+'</div><div class="feedText">'+
      '<div class="feedTop"><strong>'+esc(p.a.call)+'</strong><time title="Time to projected closest approach">T−'+duration(p.seconds).slice(3)+'</time></div>'+
      '<div class="instruction">'+esc(desc)+'</div><div class="facility">'+icon('radio-tower')+esc(p.center.id)+' '+p.center.type+'<b>·</b>'+p.center.region+icon(open?'chevron-up':'chevron-right')+'</div></div></button>'+
      (open?'<div class="resolution">Traffic '+esc(p.b.call)+' · '+p.nm.toFixed(2)+' NM / '+fmt(p.vertical)+' ft at projected closest approach. '+(p.ai?'<p>OpenAI · '+esc(p.ai)+'</p>':'')+
      (o?'<select aria-label="Proposed change">'+p.choices.map((v,i)=>'<option value="'+i+'" '+(v===o?'selected':'')+'>'+esc(actionText(v))+'</option>').join('')+'</select><button class="primary apply">Apply for 8 min in sim</button>':'Review manually.')+'</div>':'')+'</div>'
  }).join('')||'<div class="empty">'+(state.pairs.length?'No matching instructions.':'No predicted conflicts in the next eight minutes.')+'</div>'
  document.querySelectorAll('.entry').forEach((el,i)=>{
    const p=list[i]
    el.querySelector('.summary').onclick=()=>{
      const expand=opened!==p.key;opened=expand?p.key:null
      if(expand){play(false);if(state.t!==state.scanned){rescan();if(!state.pairs.some(q=>q.key===p.key))return}choose(p.a);view.reveal(p.a)}
      feed()
      if(expand)$('feed').querySelector('.open')?.scrollIntoView({block:'nearest'})
    }
    const sel=el.querySelector('select')
    if(sel){
      sel.onchange=()=>{p.index=+sel.value;p.ai=null;feed()}
      el.querySelector('.apply').onclick=()=>{
        const cmd=p.choices[p.index||0]
        state.outcomes.apply(p,state.t,p.ai?'OpenAI':'Local')
        p.a.cmd=cmd;state.scanned=null
        state.log.unshift({time:state.t,call:p.a.call,other:p.b.call,text:actionText(cmd),by:p.ai?'OpenAI':'Local',cmd})
        opened=null;rescan();toast('Applied to '+p.a.call+' in the simulation. Press play to advance.')
      }
    }
  })
}
function rescan(){
  syncRecorded()
  if(state.scanned===state.t&&state.pairs?.some(p=>p.ai)){
    feed();card();updateStats();view?.draw();return
  }
  const previous=state.scanned==null?state.pairs:undefined
  state.pairs=scan(state.flights,state.t,state.env)
  // Keep unchanged AI recommendations when applying a different pair at the same instant.
  for(const p of state.pairs){
    const old=previous?.find(q=>q.ai&&q.key===p.key&&q.a===p.a)
    if(!old)continue
    const cmd=old.choices[old.index]
    const index=p.choices.findIndex(o=>o.kind===cmd.kind&&o.value===cmd.value&&o.until===cmd.until)
    if(index>=0){p.index=index;p.ai=old.ai}
  }
  state.outcomes.observe(state.pairs,state.t,state.env)
  state.scanned=state.t
  feed();card();updateStats();view?.draw()
}
let animate,animationId,lastFrame=0,elapsed=0,pending=0
function play(value){
  if(!value&&running&&pending>0){
    const rest=pending
    pending=elapsed=0
    advance(rest)
  }
  lastFrame=performance.now()

  if(value&&ui.page==='analytics')ui.go('airspace')
  if(value&&!running)animationId=requestAnimationFrame(animate)
  if(!value)cancelAnimationFrame(animationId)
  running=value
  put($('playState'),value?'Playing':'Paused')
  $('playState').classList.toggle('playing',value)
  $('play').setAttribute('aria-label',value?'Pause simulation':'Play simulation')
  $('play').innerHTML=icon(value?'pause':'play')
  $('play').title=value?'Pause simulation':'Start simulation'
}
function measure(){
  const active=state.flights.filter(f=>!f.arrived&&!f.stationary).sort((a,b)=>a.lat-b.lat)
  active.forEach((a,i)=>{
    for(const zone of incursions(a,state.env.zones))state.violations.add(a.id+' / '+zone.name)
    for(let j=i+1;j<active.length&&(active[j].lat-a.lat)<.18;j++){
      const b=active[j]
      if(insideLimits(distance(a,b),Math.abs(a.alt-b.alt),minima(a.alt,b.alt))){state.losses.add([a.id,b.id].sort().join('/'));state.outcomes.loss(a,b,state.t,state.t===state.start)}
    }
  })
}
function advance(seconds){
  while(seconds>.0001){
    const dt=Math.min(2,seconds)
    for(const f of state.flights)step(f,dt,state.t,state.env)
    state.outcomes.advance(state.t,dt,state.env)
    seconds-=dt;state.t+=dt;measure()
  }
  if(state.flights.every(f=>f.arrived||f.stationary)&&(live||state.t>=data.lastRecord))play(false)
  if(state.t-state.scanned>=10||!running)rescan()
  else{
    const list=filtered()
    document.querySelectorAll('.entry time').forEach((el,i)=>{if(list[i])el.textContent='T−'+duration(list[i].seconds-state.t+state.scanned).slice(3)})
    syncRecorded();updateStats();card();view.draw()
  }
}
function start(snapshot=null){
  pending=elapsed=0;live=snapshot;opened=null;play(false)
  state.split=!live
  $('plane').dataset.id=''
  layout()
  $('dateLabel').textContent=live?'FlightAware snapshot':'Matched replay'
  put($('sessionDate'),live?new Date(live.start*1000).toUTCString().slice(5,16)+' UTC':'13 Nov 2026 UTC')
  for(const id of ['filter','center','region','lookup'])$(id).value=''
  Object.assign(state,createScenario(data,live),{pairs:[],outcomes:new Outcomes(),violations:new Set(),losses:new Set(),log:[]})
  state.t=state.start;state.scanned=null;state.selected=!live?state.flights.find(f=>f.call==='AAL166')||state.flights[0]:state.flights[0]
  $('time').title=new Date(state.start*1000).toUTCString()
  measure();rescan()
  $('attribution').textContent='FAA NASR · Natural Earth · '+(live?'FlightAware':'adsb.lol')
  if(view){view.resize();$('recenter').click();view.render();if(live)view.reveal(state.selected)}
}
$('compare').onclick=()=>switchDisplay(true)
$('reset').onclick=()=>start(live)
$('step').onclick=()=>{play(false);advance(60)}
$('play').onclick=()=>{play(!running);if(!running)rescan();else{opened=null;feed()}}
$('home').onclick=()=>switchDisplay(false)
$('stats').onclick=()=>ui.go('analytics')
$('log').onclick=()=>modal('log','Instruction history',state.log.map(l=>'<p>'+utc(l.time)+' · '+esc(l.call)+' · '+esc(l.by)+'<br>'+esc(l.text)+'</p>').join('')||'<p>No instructions applied yet.</p>')
for(const id of ['filter','center','region'])$(id).oninput=feed
function search(){
  const q=$('lookup').value.toUpperCase().trim(),el=$('results');el.hidden=!q
  if(!q)return
  const list=state.flights.filter(f=>[f.call,f.origin,f.dest].some(v=>v.toUpperCase().includes(q))).sort((a,b)=>Number(b.call.startsWith(q))-Number(a.call.startsWith(q)))
  el.innerHTML=list.slice(0,40).map(f=>'<button>'+esc(f.call)+'<small>'+esc(f.origin)+' → '+esc(f.dest)+'</small></button>').join('')||'<div class="empty">No matching flights</div>'
  el.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{
    el.hidden=true;$('lookup').value='';choose(list[i]);view.reveal(list[i]);$('lookup').blur()
  })
}
$('lookup').oninput=$('lookup').onfocus=search
document.addEventListener('pointerdown',e=>{
  if(!e.target.closest('.finder'))$('results').hidden=true
  if(!e.target.closest('#layers,#layerList'))$('layerList').hidden=true
})
document.onkeydown=e=>{
  if(dialog.open)return
  if(e.key==='Enter'&&e.target===$('lookup')&&!$('results').hidden)$('results').querySelector('button')?.click()
  if(e.key==='Escape'){$('results').hidden=$('layerList').hidden=true;$('lookup').blur();choose(null)}
  if(e.target.matches('input,select,button'))return
  if(e.key==='/'&&ui.page==='airspace'){e.preventDefault();$('lookup').focus()}
  if(e.key===' '){e.preventDefault();$('play').click()}
}

function sourcePage(){
  play(false)
  const ctx=live?.context||data.context
  modal('sources','Data sources',
    '<h3>'+(live?'FlightAware snapshot':'November 13 · simulated and recorded')+'</h3><p>'+esc(new Date(state.start*1000).toUTCString())+' · '+state.flights.length+' aircraft</p>'+
    (live?'<p>'+live.summary.used+' page requests · '+live.summary.excluded+' records excluded · '+esc(live.summary.stop)+'</p><p>'+esc(Object.entries(Object.groupBy(state.flights,f=>f.source)).map(([k,v])=>v.length+' '+k).join(' · '))+'</p><button class="secondary" id="demo">Return to replay</button>':
    '<p>183 flight legs from November 13, 2026, matched by aircraft and flight-leg ID. The simulation uses modeled FAA routes and archived winds. The recorded side uses adsb.lol observations on the same UTC clock. Gaps over 120 seconds are left blank. Actual landing times use the midpoint between the last airborne and first ground reports.</p>')+
    '<hr><h3>FlightAware AeroAPI</h3><p>Import an airborne US snapshot. Each request is limited to one page. Regional searches run first, followed by details and filed fixes as budget allows. Free usage varies by account and endpoint. Check <a href="https://www.flightaware.com/commercial/aeroapi/" target="_blank" rel="noreferrer">your allowance</a> first.</p>'+
    '<label><input type="password" id="fa" aria-label="FlightAware key" autocomplete="off" placeholder="'+(status.aero?'Use server key':'FlightAware API key')+'"></label><label>Maximum pages<input style="text-align:right;flex:1" type="number" min="0" max="15000" value="0" id="limit"></label>'+
    '<label class="agree"><input id="billing" type="checkbox">I verified my available allowance. Requests can incur fees.</label><div class="buttons"><button class="primary" id="import">Import snapshot</button><button class="secondary" hidden id="stop">Stop import</button></div><p id="progress"></p>'+
    '<hr><h3>FAA navigation · Nov 26, 2026</h3><p>'+fmt(Object.keys(data.nav.fixes).length)+' fix and navaid identifiers · '+fmt(data.nav.airways.length)+' airway legs · '+fmt(Object.keys(data.nav.airports).length)+' airports. Replay routes use the Oct 29 cycle.</p>'+
    '<h3>NOAA winds and FAA temporary restrictions</h3><p id="context"></p><div class="buttons"><button id="refresh" class="secondary">'+icon('refresh-cw')+'Refresh context</button><button id="notices" class="secondary">View notices</button></div>'+
    '<p>Current context applies only to FlightAware imports. Missing or expired wind observations fall back to still air. Restriction polygons are advisory footprints with unknown activation and altitude. Never use this simulator for navigation or real ATC.</p>')
  function show(c){
    $('context').textContent=c.winds.length+' wind reports · '+c.zones.length+' footprints · '+new Date(c.at).toUTCString()+' '+c.errors.join(', ')
  }
  show(ctx)
  $('notices').onclick=()=>modal('notices','FAA restriction footprints','<p>Advisory only. Includes future and potentially inactive notices. See the <a target="_blank" rel="noreferrer" href="https://tfr.faa.gov/">FAA TFR service</a> for details.</p>'+(live?.context||data.context).zones.map(z=>'<p>'+esc(z.name)+'</p>').join(''))
  if(live)$('demo').onclick=()=>{dialog.close();start()}
  $('refresh').onclick=async()=>{
    $('context').textContent='Refreshing…'
    try{
      const c=await api('context')
      data.context=c
      if(live){
        Object.assign(live.context,c);state.env.zones=c.zones;state.env.windCells.clear()
        for(const f of state.flights)f.update=0
        state.scanned=null;view.render();rescan()
      }
      if($('context'))show(c)
    }catch(e){if($('context'))$('context').textContent=e.message}
  }
  $('import').onclick=async()=>{
    const limit=+$('limit').value
    if(!$('billing').checked||!Number.isInteger(limit)||limit<1||limit>15000||!($('fa').value.trim()||status.aero)){
      $('progress').textContent='Enter a key, positive page limit and billing acknowledgment.';return
    }
    $('import').disabled=true
    try{
      const key=$('fa').value.trim();$('fa').value=''
      await api('import',{key,limit,confirm:true});poll()
    }catch(e){if($('progress')){$('progress').textContent=e.message;$('import').disabled=false}}
  }
  $('stop').onclick=()=>api('stop')
  poll()
}
async function poll(){
  clearTimeout(pollTimer)
  if(!$('progress'))return
  try{
    const j=await api('job')
    if(!$('progress')||!j.progress)return
    $('stop').hidden=j.done;$('import').disabled=!j.done
    if(!j.done){
      $('progress').textContent='Requested '+j.progress.used+' / '+j.limit+' pages · '+j.progress.count+' aircraft so far. Leave this server running.'
      pollTimer=setTimeout(poll,1500);return
    }
    const r=j.result
    $('progress').textContent=r.summary.stop+' · '+r.summary.used+' requests · '+r.flights.length+' aircraft. '+r.context.errors.join(' ')
    if(r.flights.length){
      const button=document.createElement('button');button.className='secondary';button.textContent='Load imported flights'
      button.onclick=()=>{dialog.close();start(r)};$('progress').append(button)
    }
  }catch(e){if($('progress'))$('progress').textContent=e.message}
}
$('sources').onclick=sourcePage
function review(){
  play(false);rescan()
  const pairs=filtered().slice(0,20)
  modal('review','OpenAI conflict review',
    '<p>The detection agent checks projected separation. The resolution agent chooses from maneuvers tested against the simulated fleet. You decide which changes to apply.</p>'+
    '<h3>'+pairs.length+' encounters in the current filter</h3><p>Up to two billable OpenAI calls per review. Only numerical flight states, projected separation and possible changes are sent. Keys stay in memory.</p>'+
    '<label><input id="ai" type="password" autocomplete="off" placeholder="'+(agentKey||status.ai?'Key configured':'OpenAI API key')+'"></label>'+
    '<div class="buttons"><button id="run" class="primary" '+(!pairs.length||reviewing?'disabled':'')+'>Run review</button><button class="secondary" id="clear">Clear session key</button></div><p id="message"></p>'+
    '<h3>Training references</h3><p>FAA JO 7110.65 §§ 2-1-6, 4-5-1 and 5-5-4, plus the Pilot’s Handbook of Aeronautical Knowledge chapters 11, 15 and 16. The agents receive short summaries. Their suggestions apply to this exercise only.</p>')
  $('clear').onclick=()=>{agentKey='';$('ai').value='';$('ai').placeholder=status.ai?'Server key configured':'OpenAI API key'}
  $('run').onclick=async()=>{
    agentKey=$('ai').value.trim()||agentKey;$('ai').value=''
    if(!agentKey&&!status.ai){$('message').textContent='Enter an OpenAI key.';return}
    reviewing=true;$('run').disabled=true;$('message').textContent='Reviewing encounters…'
    const version=state.pairs,reviewTime=state.t
    try{
      const numeric=f=>({altitude_ft:f.alt,heading_deg:f.heading,groundspeed_kt:f.gs,vertical_fpm:f.vs,tas_kt:f.tas})
      const cases=pairs.map((p,index)=>({index,a:numeric(p.a),b:numeric(p.b),seconds:p.seconds,lateral_nm:p.nm,vertical_ft:p.vertical,choices:p.choices.map(({kind,value})=>({kind,value}))}))
      const {results,detections=[]}=await api('review',{key:agentKey,cases})
      if(version!==state.pairs||reviewTime!==state.t){toast('Traffic changed. Review discarded.');return}
      detections.forEach(d=>state.outcomes.review(pairs[d.index],state.t,d.confirmed))
      results.forEach(r=>{pairs[r.index].index=r.choice;pairs[r.index].ai=r.reason||"Reviewed"})
      feed();if(dialogMode==='review')dialog.close();toast(results.length+' maneuvers reviewed. Local alerts retained.')
    }catch(e){if($('message'))$('message').textContent=e.message}
    finally{reviewing=false;if($('run'))$('run').disabled=false}
  }
}
$('review').onclick=review
$('settings').onclick=()=>{
  play(false)
  modal('settings','Simulator settings','<h3>Playback speed</h3><select id="speed" aria-label="Playback speed"></select><h3>Connections</h3><div class="buttons"><button id="connections" class="secondary">FlightAware</button><button id="agents" class="secondary">OpenAI</button></div><hr><p>Research simulation only. Press Space to play or pause, / to search and Escape to deselect. Drag to pan, scroll to zoom. Expand an instruction to review and apply a maneuver.</p><p>Center types outside ARTCC and region names are approximate. Model assumptions and data attribution are in the README.</p>')
  playback.bind($('speed'))
  $('connections').onclick=sourcePage;$('agents').onclick=review
}
try{
  await Promise.all(['models','map','nasr','winds','replay','context'].map(async k=>data[k==='nasr'?'nav':k]=await (await fetch('/data/'+k+'.json')).json()))
  async function connection(){
    try{status=await api('status');ui.connected(true)}
    catch{ui.connected(false);setTimeout(connection,5000)}
  }
  await connection()
  window.addEventListener('online',connection)
  window.addEventListener('offline',()=>ui.connected(false))
  data.observed=await (await fetch('/data/observed.json')).json()
  data.lastRecord=Math.max(...Object.values(data.observed).map(r=>r.arrival[1]))
  start();view=setupMap(data,state,choose)
  ui.mount(page=>{
    document.body.classList.remove('wide')
    if(page==='airspace')view.resize()
    if(page==='analytics'){play(false);if(state.scanned!==state.t)rescan()}
    updateStats();card();feed()
  })
  // Keep the expensive simulation and measurement cadence independent of
  // refresh rate. Draw a prediction from the last committed state in between.
  document.addEventListener('visibilitychange',()=>{lastFrame=performance.now()})
  animate=now=>{
    const dt=Math.max(0,Math.min(.08,(now-lastFrame)/1000))
    lastFrame=now
    if(running&&!document.hidden){
      elapsed+=dt;pending+=dt*playback.speed
      if(elapsed>=.25){
        const seconds=pending
        pending=elapsed=0
        advance(seconds)
      }else view.draw(pending)
    }
    if(running)animationId=requestAnimationFrame(animate)
  }
}catch(e){console.error(e);$('loading').innerHTML='<div role="alert">Simulator unavailable<small>Check the local server and replay files.</small><button id="retry">Reload simulator</button></div>';$('retry').onclick=()=>location.reload()}


function syncRecorded(){
  state.comparison=live?null:compare(state.flights,data.observed,state.t)
  state.byId=new Map(state.comparison?.rows.map(r=>[r.id,r])||[])
}
function layout(){
  document.body.classList.toggle('comparing',state.split)
  document.body.classList.remove('wide')
  $('compare').classList.toggle('current',state.split)
  $('home').classList.toggle('current',!state.split)
  $('home').setAttribute('aria-pressed',String(!state.split))
  $('compare').setAttribute('aria-pressed',String(state.split))
  $('compare').disabled=!!live
}
function switchDisplay(split){
  if(live&&split)return
  state.split=split
  layout();view.resize();updateStats();card();view.draw()
  window.scrollTo(0,0)
}
function metric(x,unit,digits=0){
  return x==null?'—':x.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits})+'<small> '+unit+'</small>'
}
function comparisonCard(f){
  if(!state.split)return
  const c=state.comparison,r=f&&state.byId.get(f.id),obs=r?.obs
  $('simCount').textContent=state.flights.filter(v=>!v.arrived&&!v.stationary).length+' airborne'
  $('obsCount').textContent=c.airborne+' airborne · '+c.gaps+' gaps'
  const title=$('flightTitle')
  if(title.dataset.key!==(f?.id||'')){
    title.dataset.key=f?.id||''
    title.innerHTML=f?'<button id="openFlight"><strong>'+esc(f.call)+'</strong><span class="tag">'+esc(f.type)+'</span>'+icon('chevron-right')+'</button><small>'+esc(f.origin)+' → '+esc(f.dest)+'</small>':''
    if(f)$('openFlight').onclick=()=>details(f)
  }
  const fields=(label,p,available,other)=>'<small>'+label+'</small><div>'+(available?metric(p.alt,'ft')+' · '+metric(p.gs,'kt')+' · '+degree(p.track):other)+'</div>'
  $('simState').innerHTML=f?fields('Simulation · altitude / GS / track',f,!f.arrived&&!f.stationary,f.arrived?'Arrived':'Incomplete'):'Select an aircraft on either map'
  $('obsState').innerHTML=obs?fields('ADS-B · altitude / GS / track',obs,obs.status==='Airborne',obs.status):''
  $('offset').innerHTML=r?'<small>Position gap</small><div>'+metric(r.nm,'NM',1)+'</div>':''
}
function comparisonDetails(f){
  if(live)return ''
  const c=state.comparison,r=f&&state.byId.get(f.id)
  const val=(x,unit)=>x==null?'—':x.toLocaleString('en-US',{maximumFractionDigits:1})+' '+unit
  const time=t=>new Date(t*1000).toISOString().slice(11,19)+' UTC'
  if(f){
    const record=data.observed[f.id]
    return '<h3>Recorded flight · '+esc(r.obs.status)+'</h3>'+kv([
      ['Recorded altitude',val(r.obs.alt,'ft')],['Recorded groundspeed',val(r.obs.gs,'kt')],
      ['Position gap',val(r.nm,'NM')],['Altitude · sim minus recorded',val(r.alt,'ft')],
      ['Estimated actual landing',time((record.arrival[0]+record.arrival[1])/2)],['Arrival · sim minus recorded',val(r.arrivalSeconds==null?null:r.arrivalSeconds/60,'min')]
    ])+'<p>'+record.points.length+' retained reports. '+(r.obs.span?'Current interpolation spans '+Math.round(r.obs.span)+' seconds.':'')+'</p><hr>'
  }
  return '<h3>November 13 · matched flights</h3>'+kv([
    ['Matched legs',c.rows.length],['Airborne in both',c.paired],['Recorded coverage gaps',c.gaps],['Recorded landings',c.landed],
    ['Mean horizontal distance',val(c.meanNM,'NM')],['Mean absolute altitude gap',val(c.meanAltitude,'ft')],
    ['Mean absolute speed gap',val(c.meanSpeed,'kt')],['Mean absolute arrival gap',val(c.meanArrivalSeconds==null?null:c.meanArrivalSeconds/60,'min')]
  ])+'<p>Position, altitude and speed compare simultaneous airborne samples at '+time(state.t)+'. Missing values and gaps over 120 seconds are excluded. Arrival gaps use completed simulations and the estimated recorded landing time. Start times may differ between the two flights.</p><hr>'
}
