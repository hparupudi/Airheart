import {title} from './fleet-review-view.js'
import {cohort,evaluate,severity} from './benchmark.js'
import {trialView} from './trial-view.js'
const $=id=>document.getElementById(id)
const fmt=n=>n.toLocaleString('en-US',{maximumFractionDigits:2})
const clean=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const cpa=t=>new Date(Math.round(t*1000)).toISOString().slice(11,23)

export function openBenchmark({world,bank,cadence,jump}){
 const {flights,airports}=world
 let version=0,data,page=0,cache=new Map(Object.entries(world.fleet?.scans||{}))
 const trial=trialView(bank)
 if(world.fleet){
  $('benchDensity').closest('label').hidden=true
  $('info').textContent='Fleet metrics'
 }
 function tab(isTrial,daily=false){
  $('daily').hidden=!daily
  $('info').setAttribute('aria-pressed',String(daily))
  if(daily){
   $('matchedPanel').hidden=$('trialPanel').hidden=true
   $('matchedTab').setAttribute('aria-pressed','false')
   $('trialTab').setAttribute('aria-pressed','false')
   version++
   return
  }
  $('trialPanel').hidden=!isTrial;$('matchedPanel').hidden=isTrial
  $('matchedTab').setAttribute('aria-pressed',String(!isTrial))
  $('trialTab').setAttribute('aria-pressed',String(isTrial))
  if(isTrial){version++;trial()}
  else run()
 }
 $('info').onclick=()=>tab(false,true)
 $('trialTab').onclick=()=>tab(true);$('matchedTab').onclick=()=>tab(false)

 for(const id of ['ruleSet','benchFloor','benchDensity'])$(id).onchange=run
 const [oldAir,oldGround,air,ground]=cadence.intervals
 $('methods').innerHTML='<p>Each segment must match on UTC entry time, latitude, longitude, altitude, speed and track. Exclude stationary segments and clip both to their common window, capped at the pre-Luna exit. Each side contributes only its own airborne time within that window. Trajectories already reflect human decisions and inferred routes. Comparisons cannot recover prevented conflicts.</p>'+
  '<p>Archive report intervals in seconds across retained segments</p><table><tr><th>Series</th><th>Median</th><th>95th percentile</th><th>Longest</th></tr>'+
  [air,ground,oldAir,oldGround].map((v,i)=>'<tr><td>'+['Air','Ground','Previous air','Previous ground'][i]+'</td><td>'+v.median+'</td><td>'+v.p95+'</td><td>'+v.max+'</td></tr>').join('')+'</table>'+
  '<p>'+fmt(cadence.points)+' timed positions. Another '+fmt(cadence.duplicates)+' alternate coordinates at shared timestamps and '+cadence.missing+' reports without altitude appear as amber markers only. Radar, crew reports, actual clearances, visual separation, wake categories and RVSM status are unavailable.</p>'+
  '<p>We solve for simultaneous separation on overlapping linear track legs in a local tangent plane. Episodes for one segment pair merge across gaps up to 90 seconds. Closest 3D approach uses horizontal range and barometric altitude at the same instant. Horizontal and vertical minima can occur at different times. A long gap can create or hide an apparent crossing.</p>'+
  '<p>The FAA-based model assumes 5 NM below FL600 and 10 NM above or at FL600. The terminal model assumes eligible 3 NM surveillance when both tracks are at or below 16,000 ft within 40 NM of their linked airports under one approach facility. We infer that assignment at each short interval midpoint. The wider model removes that assumption. Vertical limits are 1,000 ft through FL410, then 2,000 ft. Non-RVSM sensitivity applies 2,000 ft when both are at or above FL290.</p>'+
  '<p>Proximity requires both limits to be crossed. Close episodes include a simultaneous gap below 1 NM and 500 ft. The highest tier flags a 3D distance under 500 ft for possible near-midair review. These research tiers cannot establish an FAA violation or confirm a near midair collision.</p>'+
  '<div class="row"><a target="_blank" rel="noopener" href="https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_5.html">Radar minima ↗</a><a target="_blank" rel="noopener" href="https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_5.html">Vertical minima ↗</a><a target="_blank" rel="noopener" href="https://www.faa.gov/air_traffic/publications/atpubs/aim_html/chap7_section_7.html">FAA near-midair definition ↗</a></div>'
 if(world.fleet){
  $('methods').querySelector('p').textContent='All segments use their full airborne window on each side, including fixed recorded background. Routes can differ in duration. These are modeled episodes, not observed operational violations.'
  $('benchSide').options[1].text=title(world.review)
 }
 async function run(){
  const stamp=++version,scenario=$('ruleSet').value,floor=+$('benchFloor').value,key=$('benchDensity').value==='full'?'real':'legacy'
  $('inspect').hidden=true;$('benchCSV').disabled=true
  const entries=world.fleet?flights.map(f=>({...f,start:0,end:86400})):cohort(flights),stop=()=>stamp!==version
  try{
   for(const side of [key,'sim']){
    const id=[scenario,floor,side].join('/')
    if(cache.has(id))continue
    const progress=async pct=>{
     $('scores').innerHTML='<p>Scanning '+(side==='sim'?'simulated':'recorded')+' tracks · '+Math.floor(100*pct)+'%</p><progress max="1" value="'+pct+'"></progress>'
     await new Promise(resolve=>setTimeout(resolve,0))
    }
    await progress(0)
    const r=await evaluate(entries,side,airports,{scenario,floor:world.fleet&&!floor?-Infinity:floor,progress,stop})
    if(stop())return
    cache.set(id,r)
   }
   const get=side=>cache.get([scenario,floor,side].join('/'))
   const a=get(key),b=get('sim')
   data={real:a,sim:b,scenario,floor,key}
   const row=(label,x,y)=>'<tr><td>'+label+'</td><td>'+fmt(x)+'</td><td>'+fmt(y)+'</td><td class="'+(x<y?'up':x>y?'down':'')+'">'+(y>x?'+':'')+fmt(y-x)+'</td></tr>'
   const rate=r=>r.seconds?r.events.length*360000/r.seconds:0
   $('scores').innerHTML='<p>'+fmt(entries.length)+(world.fleet?' segments · 13 Nov 2026 UTC · Full recorded tracks vs '+(title(world.review))+' including fixed background':' matched segments · '+fmt(flights.length-entries.length)+' excluded · 13 Nov 2026 UTC · Recorded outcomes vs replay with verified changes')+'</p>'+
    '<table><tr><th>Airborne episodes</th><th>Recorded</th><th>Simulated</th><th>Change</th></tr>'+
    [2,1,0].map(i=>row(severity[i],a.levels[i],b.levels[i])).join('')+row('Total',a.events.length,b.events.length)+row('Per 100 aircraft-hours',rate(a),rate(b))+
    '<tr><td>Aircraft-hours</td><td>'+fmt(a.seconds/3600)+'</td><td>'+fmt(b.seconds/3600)+'</td><td>—</td></tr></table>'+
    '<p class="caution">Under 500 ft flags possible near-midair encounters for review. Interpolation and missing clearance data prevent confirmation. This comparison cannot rank controllers.</p>'
   $('inspect').hidden=false;$('benchCSV').disabled=false;page=0;list()
  }catch(err){if(!stop())$('scores').textContent='Scan failed. '+err.message;console.error(err)}
 }
 function list(){
  const side=$('benchSide').value,rank=$('benchRank').value,q=$('benchSearch').value.trim().toUpperCase()
  const events=data[side].events.filter(e=>(!rank||e.rank===+rank)&&e.ids.some(i=>flights[i].search.includes(q)))
  const shown=events.slice(page*5,page*5+5)
  $('encounters').innerHTML='<div class="scrollTable"><table><tr><th>Pair · UTC</th><th>3D min</th><th>At closest approach</th><th>Min H / V</th><th>Leg gap</th><th>Limits</th></tr>'+
   shown.map((e,i)=>'<tr><td><button data-jump="'+i+'">'+e.ids.map(id=>clean(flights[id].call)).join(' / ')+' ↗</button><small>'+cpa(e.t)+'</small></td><td>'+fmt(e.slant)+' ft<br><small>'+severity[e.rank]+'</small></td><td>'+e.horizontal.toFixed(3)+' NM · '+fmt(e.verticalFt)+' ft</td><td title="Horizontal at '+cpa(e.th)+' · Vertical at '+cpa(e.tv)+'">'+e.minH.toFixed(3)+' NM / '+fmt(e.minV)+' ft</td><td class="'+(e.gap>15?'warn':'')+'">'+fmt(e.gap)+' s</td><td>'+e.h+' NM · '+fmt(e.v)+' ft<br><small>'+clean(e.site||e.context)+'</small></td></tr>').join('')+
   (!shown.length?'<tr><td colspan="6">No matching encounters. Try another source or filter.</td></tr>':'')+'</table></div><div class="row pager"><span>'+fmt(events.length)+' episodes · Longest source leg at closest approach highlighted above 15 s</span><span class="space"></span><button id="backPage">Previous</button><button id="morePage">Next</button></div>'
  $('backPage').disabled=!page;$('morePage').disabled=(page+1)*5>=events.length
  $('backPage').onclick=()=>{page--;list()};$('morePage').onclick=()=>{page++;list()}
  for(const b of $('encounters').querySelectorAll('[data-jump]'))b.onclick=()=>{jump(shown[b.dataset.jump],side)}
 }
 for(const id of ['benchRank','benchSearch','benchSide'])$(id).oninput=()=>{page=0;list()}
 $('benchCSV').onclick=()=>{
  const rows=[['source','scenario','floor_ft','segment_a','segment_b','call_a','call_b','start_utc','end_utc','seconds_inside','severity','closest_utc','range_ft','horizontal_nm','vertical_ft','min_horizontal_nm','min_h_utc','min_vertical_ft','min_v_utc','source_gap_s','context','facility','rule_nm','rule_ft']]
  for(const k of ['real','sim'])for(const e of data[k].events)rows.push([k==='real'?data.key:k,data.scenario,data.floor,...e.ids,...e.ids.map(i=>flights[i].call),cpa(e.start),cpa(e.end),e.duration,severity[e.rank],cpa(e.t),e.slant,e.horizontal,e.verticalFt,e.minH,cpa(e.th),e.minV,cpa(e.tv),e.gap,e.context,e.site,e.h,e.v])
  const csv=rows.map(row=>row.map(x=>'"'+String(x).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n')
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}))
  link.download=(world.fleet?'ZTL-fleet-'+(world.review?.provider||'combined')+'-':'ZTL-')+'2026-11-13-'+data.scenario+'-'+data.floor+'-'+data.key+'.csv';link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),5000)
 }
 return {enter(){if(!$('matchedPanel').hidden&&$('inspect').hidden)run()},invalidate(){version++;cache=new Map(Object.entries(world.review?.scans||world.fleet?.scans||{}));if(!$('bench').parentElement.hidden&&!$('matchedPanel').hidden)run()}}
}
