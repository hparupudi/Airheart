import {speaker} from './flight-history.js'
import {terminalInfo} from './terminal-view.js'
import {$,clean,icon,put,fmt} from '../workspace.js'
import {categories} from './coverage.js'
import {clock} from './sample.js'
import {persist} from './flight-rules.js'
import {lookup} from './airspace.js'
import {flightWeather} from './weather.js'
import {describeWindows,enrouteRow} from './artcc.js'

const sources=['real','sim']
function extent(f){
 const paths=sources.flatMap(key=>f.side[key].spans.filter(s=>!s.estimate).map(s=>s.path))
 return [Math.min(...paths.map(p=>p[0][0])),Math.max(...paths.map(p=>p.at(-1)[0]))]
}
function profile(f){
 const [min,max]=extent(f)
 let top=0
 for(const key of sources)for(const span of f.side[key].spans)if(!span.estimate)for(const r of span.path)top=Math.max(top,r[3]||0)
 if(!top||min===max)return ''
 const ceiling=Math.ceil(top/5000)*5000
 const lines=sources.flatMap(key=>f.side[key].spans.filter(s=>!s.estimate).map(({path,outside})=>{
  const points=path.map(r=>[(300*(r[0]-min)/(max-min)).toFixed(2),(80-78*(r[3]||0)/ceiling).toFixed(2)].join(','))
  return '<polyline class="'+key+(outside?' outside':'')+'" points="'+points.join(' ')+'"/>'
 }))
 return `<div class="profile"><h3>Altitude profile</h3><small>${fmt(ceiling)} ft</small>
 <svg viewBox="0 0 300 84" preserveAspectRatio="none" role="img" aria-label="Recorded and simulated altitude over the flight leg">
 <path d="M0 2H300M0 41H300M0 80H300"/>${lines.join('')}<path id="cursor" d="M0 0V83"/></svg>
 <div class="row"><time>${clock(min)}</time><span class="space"></span><time>${clock(max)}</time></div></div>`
}
export function inspector({showOperation,now,read,estimate,estimates,showMap,report,filter,clear,points,toggle,history,openLog,flights}){
 let current,events=[],recentIndex=-1
 const box=$('detail')
 function show(f){
  current=f;recentIndex=-1
  box.scrollTop=0
  if(!f){
   box.innerHTML='<div class="empty">'+icon('crosshair')+'<h2>No aircraft selected</h2>Choose a track on the map or find a flight in Traffic.<a href="#traffic">Browse traffic</a></div>'
   return
  }
  const ids=f.parts.map(p=>p.id)
  const bundle=history(),{byFlight}=bundle
  events=[...new Set(ids.flatMap(id=>byFlight.get(id)||[]))].filter(row=>enrouteRow(row,flights,'sim')).sort((a,b)=>a[0]-b[0])
  const describe=k=>{
   const {ends,notes}=f.side[k]
   return clean([ends.join(' → '),...notes].join(' · '))
  }
  const route=f.route.map(r=>clean((r[4]?r[4]+' / ':'')+r[1])).join(' › ')
  const fleet=f.fleet,sourceName='Plan'
  const note=f.parts.some(p=>p.terminal)?'Terminal plan · Modeled operations':fleet&&f.parts.some(p=>p.fleet.reason)&&f.parts.some(p=>p.fleet.path)?'Independent plan + recorded background':fleet?.reason?'Recorded background · '+fleet.reason:fleet?'Independent plan · '+(fleet.changed?'Revised for traffic':'Initial route'):''
  const airport=([id,why])=>'<b title="'+clean(why)+'">'+clean(id||'—')+'</b>'
  box.innerHTML=`<div class="identity">
   <div class="row"><h2>${icon('plane')}${clean(f.call)}</h2><span class="type">${clean(f.type)}</span><span class="space"></span>
   <button id="deselect" aria-label="Clear selection">${icon('x')}</button></div>
   <div class="row endpoints">${airport(f.origin)}${icon('arrow-right')}${airport(f.dest)}<span class="space"></span><span>${clean(f.hex.toUpperCase())}</span></div>
   <small class="segmentInfo">${clean(f.coverage.label)} · ${clean(categories[f.coverage.category])}</small>
   ${fleet?'<small class="segmentInfo">'+clean(note)+'</small>':''}
   ${terminalInfo(f)}
   ${f.reviewed?'<small class="segmentInfo">Verified change · '+clean(f.reviewed.reason)+'</small>':''}
   <small class="segmentInfo">${f.utc} UTC · Segment${ids.length>1?'s':''} ${ids.join(', ')}</small>
   <small class="segmentInfo">ZTL ARTCC · ADS-B ${clean(describeWindows(f.side.real.windows))} · Plan ${clean(describeWindows(f.side.sim.windows))}</small>
   <small class="segmentInfo" id="ruleContext"></small>
   <div class="endpointsInfo"><div><b class="real">ADS-B</b> ${describe('real')}</div><div><b class="sim">${sourceName}</b> ${describe('sim')}</div>
   <span id="estimatedNow"></span></div>
   <p id="encounter"  hidden></p>
   <button id="locateFlight">${icon('locate-fixed')}Show on map</button>
  </div>
  <div class="telemetry"><table aria-label="Flight telemetry"><thead><tr><th>Telemetry</th><th class="real">ADS-B</th><th class="sim">${fleet?'Fleet':'Simulation'}</th></tr></thead>
  <tbody>${['Altitude','Groundspeed','Track','Est. fuel¹'].slice(0,fleet?3:4).map((name,i)=>`<tr><td>${name}</td><td id="real${i}"></td><td id="sim${i}"></td></tr>`).join('')}</tbody></table>
  ${fleet?'':'<small>¹ Baseline estimate for the full segment</small>'}</div>
  ${profile(f)}
  <div class="flightActions"><div class="row"><button id="points" aria-pressed="${points()}" title="Toggle recorded positions and alternate reports">${fmt(f.side.real.spans.reduce((n,s)=>n+(s.estimate?0:s.path.length),f.markers.length))} points</button>
  <button id="compare">Flight metrics ${icon('chevron-right')}</button></div>
  <details><summary>Planned route</summary><div class="route">${f.stationary?'Stationary · Insufficient movement to infer a flight path':route||(fleet?fleet.reason?'Recorded background':'Direct':'Track guides only')}</div></details></div>
  <div class="recent"><div class="row"><h3>${icon('radio')}ATC instructions · ${bundle.flights===flights?'Current plan':'Archived replay'}</h3></div>
  <div class="row"><button id="only">Filter ATC</button><button id="openLog" aria-haspopup="dialog">Flight log ${icon('chevron-right')}</button></div>
  <div id="recentRows"></div></div>`
  for(const b of box.querySelectorAll('[data-op]'))b.onclick=()=>showOperation(flights[+b.dataset.op],+b.dataset.at)
  $('deselect').onclick=clear;$('compare').onclick=()=>report(f)
  $('locateFlight').onclick=()=>showMap(f)
  $('openLog').onclick=()=>openLog(f)
  $('only').onclick=()=>filter(f)
  $('points').onclick=()=>{$('points').setAttribute('aria-pressed',String(toggle()))}
  tick()
 }
 function tick(){
  const f=current
  if(!f||box.parentElement.hidden)return
  const t=now()
  for(const key of sources){
   const r=read(f,key)
   const fuel=f.parts.length===1?f[key+'Stats'][3]:null
   const values=[r?r[3]==null?'Ground':fmt(r[3])+' ft':'—',r?fmt(r[4])+' kt':'—',r&&!f.stationary&&r[4]>=1?Math.round(r[5])%360+'°':'—',fuel==null?'—':fmt(fuel)+' kg']
   values.slice(0,f.fleet?3:4).forEach((v,i)=>put($(key+i),v))
  }
  const labels=sources.filter(k=>estimate(f,k)).map(k=>k==='real'?'ADS-B':'Plan')
  put($('estimatedNow'),labels.length?'Estimated position · '+labels.join(' / '):estimates()?'':'Estimates hidden')
  const part=f.parts.find(p=>p.real[0][0]<=t&&t<=p.real.at(-1)[0])||f.parts[0]
  const rule=part.ruleContext||(part.ruleContext=persist(part,part.real,{weather:flightWeather(part,part.real?.[0]?.[0])}))
  const pos=read(f,'real')||read(f,'sim')
  const space=pos?lookup(pos):null
  const transitions=rule.transitions?.length?rule.transitions.map(e=>(e.accepted?'':'rejected ')+(e.reason||e.type)).join('; '):'No modeled IFR pickup or cancellation'
  put($('ruleContext'),(rule.rule+' · '+rule.provenance+(rule.confidence!=null?' · score '+rule.confidence.toFixed(2)+' uncalibrated':'')+
   (space?' · Class '+space.class+(space.coverage==='modeled'?' modeled':''):'')+
   ' · retrieved FAA rule cards from type, callsign, altitude and route; not a verified clearance'+
   (rule.retrieved?.length?' · '+rule.retrieved.map(card=>card.id).join(', '):'')+
   (rule.features?.weather?' · airport METAR recorded; en-route VMC unknown':' · weather missing')+' · '+transitions))
  const cursor=$('cursor')
  if(cursor){
   const [min,max]=extent(f)
   cursor.style.display=t<min||t>max?'none':''
   cursor.setAttribute('transform','translate('+300*(t-min)/(max-min)+' 0)')
  }
  const index=events.findLastIndex(r=>r[0]<=t)
  if(index===recentIndex&&$('recentRows').children.length)return
  recentIndex=index
  $('recentRows').innerHTML=events.slice(Math.max(0,index-2),index+1).reverse().map(row=>{
   const [at,i,,site,msg]=row
   return '<div><time>'+clock(at)+'</time> '+clean(site)+' · '+clean(speaker(row))+'<p>'+clean(i===f.id?'':flights[i].call+' · ')+clean(msg)+'</p></div>'
  }).join('')||(f.fleet?.reason?'<p>Kept in the conflict scan as recorded traffic.</p>':'<p>No instructions yet at this time.</p>')
 }
 return {show,tick}
}
