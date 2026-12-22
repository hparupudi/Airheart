import {sample,clock,pos} from './sample.js'
import {distance} from '../engine.js'
import {clean,put} from '../workspace.js'
import {difference,measure} from './comparison.js'
const $=id=>document.getElementById(id)
const number=n=>n==null?'—':n.toLocaleString('en-US',{maximumFractionDigits:2})
function change(real,sim,short=false){
 const d=difference(real,sim)
 if(!d)return '—'
 const sign=d.delta>0?'+':d.delta<0?'−':''
 const absolute=sign+number(Math.abs(d.delta))
 const percent=d.percent==null?null:sign+Math.abs(d.percent).toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1})+'%'
 if(short&&percent&&Math.abs(d.percent)>=100)return sign+number(Math.round(Math.abs(d.percent)))+'%'
 return short?percent??absolute:absolute+(percent?' ('+percent+')':'')
}
const tone=(a,b)=>b<a?'down':b>a?'up':''
export function scoreboard(flights,log,report,ui,jump){
 let real,sim,version=0,running=false,page=0
 const open=(type='')=>{
  $('alertType').value=type;$('alertQuery').value=''
  page=0;ui.go('conflicts');list()
 }
 $('airCard').onclick=()=>open('air')
 $('surfaceCard').onclick=()=>open('surface')
 function list(){
  if(ui.page!=='conflicts')return
  const key=$('alertSource').value,type=$('alertType').value,q=$('alertQuery').value.toUpperCase().trim()
  const scan=key==='real'?real:sim
  const events=(scan?.events||[]).filter(e=>e.type!=='runway'&&(!type||type===e.type)&&e.ids.some(i=>flights[i].search.includes(q)))
  const pages=Math.max(1,Math.ceil(events.length/50))
  page=Math.min(page,pages-1)
  const rows=events.slice(50*page,50*page+50)
  put($('alertCount'),number(events.length)+' alerts')
  $('alertRows').innerHTML=rows.map(e=>{
   const [a,b]=e.ids.map(i=>sample(flights[i][key],e.t))
   const range=distance(pos(a),pos(b))
   return '<tr><td><button>'+clock(e.t)+'</button></td><td>'+e.ids.map(i=>clean(flights[i].call)).join(' / ')+'</td><td>'+(e.type==='air'?'Airborne':'Surface')+'</td><td>'+range.toFixed(3)+'</td><td>'+(e.type==='air'?number(Math.abs(a[3]-b[3])):'—')+'</td><td>'+(e.end-e.t)+'</td></tr>'
  }).join('')||'<tr><td colspan="6" class="empty">'+(scan?'No matching alerts. Change the source or filters.':running?'Scanning tracks…':'Scan unavailable. Reload to retry.')+'</td></tr>'
  $('alertRows').onclick=e=>{
   const event=rows[e.target.closest('tr')?.sectionRowIndex]
   if(event)jump(event,key)
  }
  $('alertPrev').disabled=!page;$('alertNext').disabled=page+1>=pages
  put($('alertPage'),(page+1)+' / '+pages)
  $('alertRows').parentElement.parentElement.scrollTop=0
 }
 for(const id of ['alertSource','alertType','alertQuery'])$(id).oninput=()=>{page=0;list()}
 $('alertPrev').onclick=()=>{page--;list()}
 $('alertNext').onclick=()=>{page++;list()}
 function render(){
  list()
  if(!real||!sim){
   $('conflictReport').textContent='Scanning recorded and simulated tracks for the full UTC day…'
   return
  }
  const a=real.counts,b=sim.counts
  for(const k of ['air','surface']){
   $(k+'Counts').innerHTML='<b>'+number(a[k])+'</b> → <b>'+number(b[k])+'</b><small class="'+tone(a[k],b[k])+'">'+change(a[k],b[k],true)+'</small>'
  }
  function row(label,x,y,bold=false){
   return '<tr class="'+(bold?'total':'')+'"><td>'+label+'</td><td>'+number(x)+'</td><td>'+number(y)+'</td><td class="'+tone(x,y)+'">'+change(x,y)+'</td></tr>'
  }
  const stages=(label,k)=>'<tr><td>'+label+'</td><td>'+number(report.initial[k])+'</td><td>'+number(report.remaining[k])+'</td><td>'+number(b[k])+'</td></tr>'
  const header='<tr><th>Proximity alerts</th><th>ADS-B</th><th>Simulation</th><th>Change</th></tr>'
  $('conflictReport').innerHTML='<p>13 November 2026 UTC · Atlanta Center · Full day including applied decisions</p>'+
   '<table>'+header+row('Airborne',a.air,b.air)+row('Surface',a.surface,b.surface)+row('Combined',a.total,b.total,true)+'</table>'+
   '<p>In '+number(sim.longHold)+' simulated and '+number(real.longHold)+' recorded surface alerts, one or both aircraft stayed within 6 m of their alert position for over a minute around onset.</p>'+
   '<h3>Alerts per 100 aircraft-hours</h3><table>'+header+
   row('Airborne',real.rates.air,sim.rates.air)+row('Surface',real.rates.surface,sim.rates.surface)+'</table>'+
   '<p class="comparisonNote">Eligible aircraft-hours, recorded → simulated · Air '+number(real.seconds.air/3600)+' → '+number(sim.seconds.air/3600)+' · Surface '+number(real.seconds.surface/3600)+' → '+number(sim.seconds.surface/3600)+'</p>'+
   '<h3>Simulation stages</h3><table><tr><th>Screen</th><th>Initial</th><th>After local solver</th><th>Current replay</th></tr>'+
   stages('Airborne','air')+stages('Surface','surface')+stages('Runway slots','runway')+'</table>'+
   '<p>Runway slots under 65 seconds apart are simulation-only. ADS-B lacks tower clearances, so these are excluded from the comparison.</p>'+
   '<p>The benchmark in Analytics uses continuous geometry and matched time windows. This panel uses fixed sampling. These alerts flag proximity. They do not establish FAA violations, collision risk or controller error. Taxi timing, holds and coverage differ between tracks.</p>'+
   '<details><summary>How alerts are counted</summary><p>Both tracks use the same pair screen. At or above 10,000 ft, both aircraft must be within 5 NM horizontally and less than 1,000 ft apart vertically (2,000 ft if either is above 41,000 ft). Sample every 10 seconds and merge gaps up to 90 seconds.</p>'+
   '<p>On the surface, both must be on the ground, less than 0.025 NM (46 m) apart and at least one moving at 4 kt or more. Sample every 2 seconds and merge gaps up to 15 seconds. Repeated alerts on different segments count separately. Rates divide by eligible sampled aircraft time. A brief event between samples may be missed.</p></details>'
 }
 // Only a verified trajectory change requires a rescan. Coalesce updates and
 // discard stale results if another path changed during the scan.
 async function update(){
  version++
  if(running)return
  running=true
  try{
   for(const k of ['air','surface'])$(k+'Counts').textContent='Comparing…'
   sim=null;render()
   real??=await measure(flights,log,'real')
   let revision
   do{
    revision=version
    sim=await measure(flights,log,'sim')
   }while(revision!==version)
   render()
  }catch(e){
   console.error(e)
   for(const k of ['air','surface'])$(k+'Counts').textContent='Unavailable'
   $('conflictReport').textContent='Unable to complete the full-day comparison.'
  }finally{running=false;if(!sim)list()}
 }
 return {update,open,list}
}
