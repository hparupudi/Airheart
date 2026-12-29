import {centerModes,centerPolicy} from './center-policy.js'
import {comparison} from './comparison.js'
import {results,badge} from './separation-view.js'
import {measure} from './comparison.js'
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
 let sampled
 async function dashboard(){
  const stamp=++version,results=$('sampledResults')
  $('sampledPanel').hidden=false
  $('daily').hidden=$('trialPanel').hidden=$('matchedPanel').hidden=true
  for(const id of ['info','sampledTab','matchedTab','trialTab'])$(id).setAttribute('aria-pressed',String(id==='sampledTab'))
  results.textContent='Scanning sampled air and surface traffic…'
  try{
   sampled??=Promise.all(['real','sim'].map(k=>measure(flights,world.log,k)))
   const [a,b]=await sampled
   if(stamp!==version)return
   const rows=['air','surface'].map(k=>{
    const delta=b.counts[k]-a.counts[k]
    const cell=v=>'<td>'+(v==null?'Unknown':fmt(v))+'</td>'
    return '<tr><th>'+(k==='air'?'Air':'Surface')+'</th>'+cell(a.counts[k])+cell(b.counts[k])+
     '<td class="'+(delta>0?'increase':'')+'">'+(delta>0?'+':'')+fmt(delta)+'</td>'+
     cell(a.seconds[k]/3600)+cell(b.seconds[k]/3600)+cell(a.rates[k])+cell(b.rates[k])+'</tr>'
   })
   results.innerHTML='<div class="scrollTable"><table><tr><th>Phase</th><th>ADS-B</th><th>Plan</th><th>Change</th><th>ADS-B h</th><th>Plan h</th><th>ADS-B / 100 h</th><th>Plan / 100 h</th></tr>'+rows.join('')+'</table></div>'
  }catch{
   sampled=null
   if(stamp===version)results.textContent='Scan failed. Select Sampled dashboard to retry.'
  }
 }
 $('sampledTab').onclick=dashboard
 function tab(isTrial,daily=false){
  $('sampledTab').setAttribute('aria-pressed','false')
  $('sampledPanel').hidden=true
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
 $('methods').innerHTML='<p>The fleet scan includes each available track, including fixed background. Only the archived matched-cohort comparison requires identical starts and clips both sides to their shared window. Each side contributes only its own airborne time within that window. Trajectories already reflect human decisions and inferred routes. Comparisons cannot recover prevented conflicts.</p>'+
  '<p>Archive report intervals in seconds across retained segments</p><table><tr><th>Series</th><th>Median</th><th>95th percentile</th><th>Longest</th></tr>'+
  [air,ground,oldAir,oldGround].map((v,i)=>'<tr><td>'+['Air','Ground','Previous air','Previous ground'][i]+'</td><td>'+v.median+'</td><td>'+v.p95+'</td><td>'+v.max+'</td></tr>').join('')+'</table>'+
  '<p>'+fmt(cadence.points)+' timed positions. Another '+fmt(cadence.duplicates)+' alternate coordinates at shared timestamps and '+cadence.missing+' reports without altitude appear as amber markers only. Radar, crew reports, actual clearances, visual separation, wake categories and RVSM status are unavailable.</p>'+
  '<p>We solve for simultaneous separation on overlapping linear track legs in a local tangent plane. Common observability separates recurrences immediately. Legacy models merge gaps up to 90 seconds. Closest 3D approach uses horizontal range and barometric altitude at the same instant. Horizontal and vertical minima can occur at different times. A long gap can create or hide an apparent crossing.</p>'+
  '<p>Standardized applies 5 NM and 1,000 ft through FL410, then 2,000 ft, subject to verified exceptions. Context-aware applies 2,000 ft when both aircraft are at or above FL290 without verified eligibility. These are simulation profiles.</p>'+
  '<p>The common geometry screen assumes 5 NM below FL600 and 10 NM above or at FL600. The legacy terminal proxy assumes eligible 3 NM surveillance when both tracks are at or below 16,000 ft within 40 NM of their linked airports under one approach facility. We infer that assignment at each short interval midpoint. The wider model removes that assumption. Vertical limits are 1,000 ft through FL410, then 2,000 ft. Non-RVSM sensitivity applies 2,000 ft when both are at or above FL290.</p>'+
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
   $('benchFloor').disabled=scenario==='common'
   if(scenario==='common'){
    $('benchFloor').value='0'
    const result=await comparison(world,s=>{if(!stop())$('scores').textContent=s})
    if(stop())return
    data={...result,scenario,floor:0,key:'real'}
    $('scores').innerHTML=results(result,world)
    $('inspect').hidden=false;$('benchCSV').disabled=false;page=0;list()
    return
   }
   for(const side of [key,'sim']){
    const id=[scenario,floor,side].join('/')
    if(cache.has(id))continue
    const progress=async pct=>{
     $('scores').innerHTML='<p>Scanning '+(side==='sim'?'simulated':'recorded')+' tracks · '+Math.floor(100*pct)+'%</p><progress max="1" value="'+pct+'"></progress>'
     await new Promise(resolve=>setTimeout(resolve,0))
    }
    await progress(0)
    const policy=Object.hasOwn(centerModes,scenario)?
     centerPolicy(world,side==='sim'?world.centerEvidence:undefined,scenario):scenario
    const r=await evaluate(entries,side,airports,{scenario:policy,floor:world.fleet&&!floor?-Infinity:floor,progress,stop})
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
   shown.map((e,i)=>'<tr><td><button data-jump="'+i+'">'+e.ids.map(id=>clean(flights[id].call)).join(' / ')+' ↗</button><small>'+cpa(e.t)+'</small></td><td>'+fmt(e.slant)+' ft<br><small>'+severity[e.rank]+'</small></td><td>'+e.horizontal.toFixed(3)+' NM · '+fmt(e.verticalFt)+' ft</td><td title="Horizontal at '+cpa(e.th)+' · Vertical at '+cpa(e.tv)+'">'+e.minH.toFixed(3)+' NM / '+fmt(e.minV)+' ft</td><td class="'+(e.gap>15?'warn':'')+'">'+fmt(e.gap)+' s</td><td>'+e.h+' NM · '+fmt(e.v)+' ft<br><small>'+(e.assessment?badge(e):clean(e.site||e.context))+'</small></td></tr>').join('')+
   (!shown.length?'<tr><td colspan="6">No matching encounters. Try another source or filter.</td></tr>':'')+'</table></div><div class="row pager"><span>'+fmt(events.length)+' episodes · Longest source leg at closest approach highlighted above 15 s</span><span class="space"></span><button id="backPage">Previous</button><button id="morePage">Next</button></div>'
  $('backPage').disabled=!page;$('morePage').disabled=(page+1)*5>=events.length
  $('backPage').onclick=()=>{page--;list()};$('morePage').onclick=()=>{page++;list()}
  for(const b of $('encounters').querySelectorAll('[data-jump]'))b.onclick=()=>{jump(shown[b.dataset.jump],side)}
 }
 for(const id of ['benchRank','benchSearch','benchSide'])$(id).oninput=()=>{page=0;list()}
 $('benchCSV').onclick=()=>{
  const rows=[['source','scenario','floor_ft','segment_a','segment_b','call_a','call_b','start_utc','end_utc','seconds_inside','severity','closest_utc','range_ft','horizontal_nm','vertical_ft','min_horizontal_nm','min_h_utc','min_vertical_ft','min_v_utc','source_gap_s','context','facility','rule_nm','rule_ft','classification','rationale','quality','max_gap','supported_s','shortfall_s','sources','raw_hits','track_sources','runway_warnings','path_revisions']]
  for(const k of ['real','sim'])for(const e of data[k].events)rows.push([k==='real'?data.key:k,data.scenario,data.floor,...e.ids,...e.ids.map(i=>flights[i].call),cpa(e.start),cpa(e.end),e.duration,severity[e.rank],cpa(e.t),e.slant,e.horizontal,e.verticalFt,e.minH,cpa(e.th),e.minV,cpa(e.tv),e.gap,e.context,e.site,e.h,e.v,e.assessment?.classification||'',e.assessment?.rationale||'',e.common||'',e.maxGap??'',e.supported??'',e.belowSeconds??'',(e.assessment?.sources.length?e.assessment.sources:e.screenSources)?.join(' / ')||'',e.hits??'',e.aircraft?.map(p=>p.quality.source).join('/')||'',e.runwayWarnings?.join(' / ')||'',e.pathRevisions?.join('/')||''])
  const csv=rows.map(row=>row.map(x=>'"'+String(x).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n')
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}))
  link.download=(world.fleet?'ZTL-fleet-'+(world.review?.provider||'combined')+'-':'ZTL-')+'2026-11-13-'+data.scenario+'-'+data.floor+'-'+data.key+'.csv';link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),5000)
 }
 return {enter(){if(!$('matchedPanel').hidden&&$('inspect').hidden)run()},invalidate(){sampled=null;version++;if(!$('sampledPanel').hidden)dashboard();cache=new Map(Object.entries(world.control?{}:world.review?.scans||world.fleet?.scans||{}));data=null;$('inspect').hidden=true;$('benchCSV').disabled=true;if(!$('bench').parentElement.hidden&&!$('matchedPanel').hidden)run()}}
}
