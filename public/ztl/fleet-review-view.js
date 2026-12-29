import {studyRun} from './center-replay.js'
import {$,clean,fmt} from '../workspace.js'
import {centerPolicy,centerModes,defaultMode} from './center-policy.js'
import {clock} from './sample.js'
import {combinedReview,review,readReview,saveReview,installReview,limit,mockProvider} from './fleet-review.js'

async function request(packet){
 const response=await fetch('/api/fleet/proposal',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({confirm:true,packet})})
 if(!response.ok)throw Error('Model unavailable. Check the local server and key.')
 return response.json()
}
export const title=run=>run?.study?centerModes[run.mode]+' · Solver + Luna':run?run.provider==='mock'?'Mock review':'Plan + Luna':'Combined plan'
export function totals(run){
 if(run?.study)return title(run)+' · '+fmt(run.decisions.length)+' decisions · '+fmt(run.accepted)+' accepted · '+fmt(run.rejected)+' rejected · '+fmt(run.skipped)+' skipped'
 if(run?.groups)return 'Archived Luna run · '+run.accepted+' applied here · '+run.archived+' archived · '+fmt(run.rejected)+' previously rejected · '+fmt(run.skipped)+' skipped · '+run.net+' net episodes'
 return run?title(run)+' · '+centerModes[run.mode]+' · '+fmt(run.reviewed)+' reviewed · '+run.accepted+' accepted · '+fmt(run.rejected)+' rejected · '+fmt(run.skipped)+' skipped · '+(run.net>0?'+':'')+run.net+' net episodes':'Deterministic plan · Review off'
}
export function reviewPanel(world,refresh,pause,openDecisions,read,resetControl=()=>{}){
 $('monitor').insertAdjacentHTML('afterend',`<section id="fleetReview">
  <h2>Luna review</h2>
  <div class="row"><label>En-route separation <select id="reviewMode"><option value="standardized">Standardized</option><option value="context">Context-aware</option></select></label></div>
  <p id="modeNote"></p>
  <div class="row"><button id="loadStudy">Load full-day benchmark</button></div>
  <div class="row"><button id="loadFleetRun">Load archived Luna run</button><small>Original rules · No API cost</small></div>
  <p>Start a separate small batch from the original airport schedule. Only the closest eligible pairs enter the batch. Airport schedules and recorded background stay locked. The mock runs locally and gives no evidence of model performance.</p>
  <div class="row"><label>Provider <select id="reviewProvider"><option value="mock">Mock · offline</option><option value="luna">Luna · paid</option></select></label>
  <label>Cases <input type="number" min="1" max="${limit}" value="4" id="reviewSize"></label></div>
  <div class="row"><button id="reviewStart">Run mock</button><button id="reviewLoad">Recheck saved batch</button>
  <button id="reviewReset" disabled>Restore airport schedule</button></div>
  <small>Batches are saved separately by provider and separation mode. Reload checks the saved local run without a model call.</small>
  <p id="reviewProgress" role="status"></p><div id="reviewResults"></div></section>`)
 const staticDemo=document.documentElement.hasAttribute('data-static')
 if(staticDemo)$('reviewProvider').querySelector('[value=luna]').remove()
 const start=$('reviewStart'),load=$('reviewLoad'),reset=$('reviewReset'),source=$('reviewProvider'),size=$('reviewSize')
 const mode=$('reviewMode')
 mode.value=world.separationPolicy?.mode??defaultMode
 function selectMode(){
  world.separationPolicy=centerPolicy(world,world.centerEvidence,mode.value)
  $('modeNote').textContent=(mode.value==='standardized'?
   'Simulation assumes 5 NM and 1,000 ft through FL410, then 2,000 ft. Verified exceptions override these defaults.':
   'Unknown RVSM eligibility uses 2,000 ft when both aircraft are at or above FL290. Unknown wake applicability keeps a 10 NM planning buffer.')+
   ' Switching modes loads the matching full-day solver and Luna tracks. No model call is needed.'
 }
 selectMode()
 const progress=message=>$('reviewProgress').textContent=message
 function controls(busy=false){
  for(const el of [start,load,reset,source,size,mode,$('loadStudy'),$('loadFleetRun'),$('loadAtcRun')])el.disabled=busy
  $('loadAtcRun').hidden=!!world.review?.groups||!!world.review?.study||$('loadFleetRun').hidden
  reset.disabled=busy||!world.review
  start.textContent=source.value==='mock'?'Run mock':'Review with Luna…'
  if(!busy){
   try{load.disabled=!readReview(localStorage,source.value,mode.value)}
   catch{load.disabled=true;progress('Saved batch unavailable. You can run a new review.')}
  }
 }
 function display(run){
  $('atcLoadStatus').hidden=true
  const archive=$('verdict').querySelector('[value=archived]')
  archive.hidden=!run?.archived
  if(archive.hidden&&$('verdict').value==='archived')$('verdict').value='applied'
  resetControl()
  installReview(world,run)
  refresh()
  progress(totals(run)+(run?.groups?' · '+fmt(run.returned)+' submitted · '+fmt(run.abstained)+' abstained · Conservative cost $'+run.allocatedUSD.toFixed(3):''))
  const box=$('reviewResults')
  box.replaceChildren()
  if(!run)return
  const rows=[...run.decisions].sort((a,b)=>Number(b.status==='accepted')-Number(a.status==='accepted'))
  const lines=document.createElement('div')
  let page=0
  function render(){
   const filtered=filter.value?rows.filter(d=>d.status===filter.value):rows
   const n=Math.max(1,Math.ceil(filtered.length/50))
   page=Math.min(page,n-1)
   prev.disabled=page===0;next.disabled=page===n-1
   label.textContent=(page+1)+' / '+n
   lines.innerHTML=filtered.slice(page*50,page*50+50).map(d=>'<p><time>'+clock(d.t)+'</time> '+d.ids.map(i=>clean(world.flights[i].call)).join(' / ')+' · <b>'+clean(d.status)+'</b><br>'+clean(d.reason)+'</p>').join('')||'<p>No matching decisions.</p>'
  }
  const filter=document.createElement('select'),prev=document.createElement('button'),next=document.createElement('button'),label=document.createElement('span')
  filter.setAttribute('aria-label','Review outcome')
  for(const v of ['','accepted','rejected','skipped','archived'])filter.add(new Option(v?v[0].toUpperCase()+v.slice(1):'All decisions',v))
  filter.onchange=()=>{page=0;render()}
  prev.textContent='Previous';next.textContent='Next'
  prev.onclick=()=>{page--;render()};next.onclick=()=>{page++;render()}
  if(run.groups||run.study){
   const bar=document.createElement('div')
   bar.className='row';bar.append(filter,prev,label,next);box.append(bar)
  }
  box.append(lines);render()
 }
 async function begin(restore){
  const provider=source.value
  let saved
  if(restore){
   try{saved=readReview(localStorage,provider,mode.value)}catch{}
   if(!saved)return progress('No valid saved review. Run a new batch.')
  }
  const n=saved?saved.length:size.valueAsNumber
  if(!Number.isInteger(n)||n<1||n>limit)return progress('Choose 1–'+limit+' cases.')
  if(!restore&&provider==='luna'&&!confirm('Send up to '+n+' simulated cases to the configured model? Paid API charges apply. This replaces the saved Fleet Plan model batch on success.'))return
  pause();controls(true)
  try{
   const run=await review(world,{n,provider,saved,propose:provider==='mock'?mockProvider:request,progress})
   display(run)
   if(!restore)try{saveReview(localStorage,run)}catch{progress(totals(run)+' · Unable to save in this browser.')}
  }catch{progress('Review stopped. Check the saved batch or provider settings. No new batch applied.')}
  finally{controls()}
 }
 async function loadFull(){
  const notice=$('atcLoadStatus')
  notice.hidden=false
  notice.textContent='Opening verified local results…'
  pause();controls(true);progress(notice.textContent)
  try{
   const response=staticDemo?await fetch('/ztl/verified.json'):await fetch('/api/fleet/verified',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
   if(!response.ok)throw Error()
   const bytes=staticDemo?await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():await response.arrayBuffer()
   const digest=await crypto.subtle.digest('SHA-256',bytes)
   const hash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
   const run=combinedReview(world,JSON.parse(new TextDecoder().decode(bytes)),await read('schedule-review'),hash)
   display(run)
  }catch{
   notice.textContent='No matching verified run available. Check the local server and try again.'
   progress(notice.textContent)
  }
  finally{controls()}
 }
 $('loadFleetRun').onclick=loadFull
 $('loadAtcRun').onclick=()=>{openDecisions();loadFull()}
 let initial
 async function loadStudy(){
  const previous=world.separationPolicy.mode
  pause();controls(true);progress('Checking full-day benchmark…')
  try{
   const [base,plan]=await Promise.all([initial||read('center-initial'),read('center-'+mode.value)])
   const run=studyRun(world,base,plan,mode.value)
   initial=base
   selectMode()
   $('ruleSet').value=mode.value
   display(run)
  }catch(error){
   mode.value=previous
   selectMode()
   console.error(error)
   progress('Benchmark unavailable. Check the Center files and retry Load full-day benchmark.')
  }finally{controls()}
 }
 mode.onchange=$('loadStudy').onclick=loadStudy
 source.onchange=()=>controls()
 start.onclick=()=>begin(false)
 load.onclick=()=>begin(true)
 reset.onclick=()=>{display(null);controls()}
 controls();progress(totals())
 if(new URLSearchParams(location.search).get('review')==='luna')openDecisions()
 if(staticDemo&&!document.documentElement.hasAttribute('data-saved')){
  $('loadFleetRun').hidden=$('loadAtcRun').hidden=true
  $('loadFleetRun').disabled=true
 }
 return loadStudy()
}
