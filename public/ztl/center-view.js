import {$,clean,fmt} from '../workspace.js'
import {distance} from '../engine.js'
import {pos,sample} from './sample.js'
import {centerModes} from './center-policy.js'
import {studyScopes,filters,studyPair} from './center-replay.js'

const stages={initial:'Initial',deterministic:'Solver',combined:'After Luna'}
const calls=(world,event)=>event.ids.map(id=>clean(world.flights[id].call)).join(' / ')
const outcome=row=>row.status==='existing'?'Existing':row.status==='solver'?'Resolved by solver':'Resolved by Luna'
const stageOf=(row,event)=>Object.keys(stages).find(k=>row[k]===event)
const change=row=>row.change?row.change+' · '+stages[row.stage]:''
const time=t=>new Date(Math.round(t*1000)).toISOString().slice(11,23)

export function benchmarkControls(world,ui){
 const source=$('alertSource'),option=new Option('Center benchmark','study')
 source.add(option)
 const select=(id,label,options)=>{
  const el=document.createElement('select')
  el.id=id;el.setAttribute('aria-label',label)
  for(const [key,value] of Object.entries(options))el.add(new Option(value,key))
  $('alertType').before(el)
  return el
 }
 const scope=select('studyScope','Benchmark population',studyScopes)
 const kind=select('studyKind','Resolution status',filters)
 function toggle(){
  const active=source.value==='study'
  for(const el of [scope,kind])el.hidden=!active
  for(const id of ['alertType','alertKind','predictionPanel'])$(id).hidden=active
  $('alerts').querySelector('th:nth-child(3)').textContent=active?'Outcome':'Assessment'
  $('conflicts').querySelector('h2').textContent=active?'Benchmark breakdown':'Full-day comparison'
 }
 function reset(){
  option.hidden=option.disabled=!world.review?.study||!!world.control
  if(!option.disabled)source.value='study'
  else if(source.value==='study')source.value='sim'
  toggle()
 }
 $('daily').addEventListener('click',e=>{
  const target=e.target.closest('[data-study]')
  if(!target||option.disabled)return
  scope.value=target.dataset.study
  kind.value=target.dataset.outcome||'existing';$('alertQuery').value=$('pairGroup').value=''
  source.value='study'
  source.dispatchEvent(new Event('input'))
  ui.go('conflicts')
 })
 function report(groups){
  const before=groups.original.length,left=groups.existing.length
  const created=groups.changes.filter(({row})=>row.change==='New').length
  const rate=before?((before-left)*100/before).toFixed(2)+'%':'—'
  const button=(k,name,count)=>'<button data-show="'+k+'" aria-pressed="'+(kind.value===k)+'">'+name+'<b>'+fmt(count)+'</b></button>'
  const box=$('conflictReport')
  box.innerHTML='<p>'+centerModes[world.review.mode]+' · '+studyScopes[scope.value]+'<br>13 Nov 2026 UTC · All pairs</p>'+
   '<div class="studyCounts">'+button('original','Original conflicts',before)+
   button('solver','Resolved by solver',groups.solver.length)+button('luna','Resolved by Luna',groups.luna.length)+
   button('existing','Existing after Luna',left)+button('changes','New or worsened',groups.changes.length)+'</div>'+
   '<h3>'+fmt(before-left)+' net cleared · '+rate+'</h3><p>'+fmt(groups.solver.length)+' solver resolutions + '+fmt(groups.luna.length)+
   ' Luna resolutions − '+fmt(created)+' new episodes. '+fmt(groups.changes.length-created)+' worsened episodes already belong to the other counts.</p>'+
   '<p>Each stage matches the same pair over overlapping times once. A displaced encounter counts as one removal and one new episode. The solver includes airport scheduling.</p>'+
   '<p>'+(scope.value==='high'?'Both aircraft strictly above 10,000 ft. Gaps up to 90 seconds merge.':'Both aircraft in modeled Atlanta Center windows. Episodes are continuous.')+
   ' Select a time to compare paths. Choose a sector replay source for independent telemetry checks.</p>'
  box.onclick=e=>{
   const b=e.target.closest('[data-show]')
   if(b){kind.value=b.dataset.show;kind.dispatchEvent(new Event('input'));box.querySelector('[data-show="'+kind.value+'"]').focus()}
  }
 }
 function render(page,jump){
  const groups=world.review.study.groups[scope.value],items=groups[kind.value]
  const query=$('alertQuery').value.trim().toUpperCase(),group=$('pairGroup').value
  const hits=items.filter(({event:{ids}})=>(!group||(group==='fixed')===ids.every(i=>world.flights[i].fleet.reason))&&
   ids.some(i=>world.flights[i].search.includes(query)))
  const pages=Math.max(1,Math.ceil(hits.length/50))
  page=Math.min(page,pages-1)
  const rows=hits.slice(page*50,page*50+50)
  $('alertRows').innerHTML=rows.map(({row,event:e},i)=>
   '<tr data-study-row="'+i+'"><td><button aria-label="Inspect '+calls(world,e)+' at '+time(e.t)+' UTC">'+time(e.t)+'</button></td>'+
   '<td>'+calls(world,e)+'</td><td>'+(kind.value==='changes'?change(row):outcome(row))+
   '</td><td>'+e.horizontal.toFixed(3)+'</td><td>'+fmt(e.verticalFt)+'</td><td>'+e.duration.toFixed(1)+'</td></tr>').join('')||
   '<tr><td colspan="6" class="empty">No matching episodes. Change the outcome, pair filter or callsign.</td></tr>'
  $('alertRows').onclick=e=>{
   const tr=e.target.closest('[data-study-row]')
   if(tr)jump({...rows[tr.dataset.studyRow].event,study:rows[tr.dataset.studyRow],population:scope.value},'sim')
  }
  $('alertCount').textContent=fmt(hits.length)+' of '+fmt(items.length)+' · '+centerModes[world.review.mode]
  $('alertPage').textContent=(page+1)+' / '+pages
  $('alertPrev').disabled=!page;$('alertNext').disabled=page+1>=pages
  $('alerts').querySelector('.tableWrap').scrollTop=0
  const reference={existing:'Final',original:'Initial',changes:'Changed stage',solver:'Initial',luna:'Solver'}
  $('alerts').querySelector('.pager').firstChild.textContent=reference[kind.value]+' closest approach · Select a time to inspect'
  report(groups)
  return page
 }
 return {render,reset,toggle}
}

function explanation(world,row,event,pair){
 const {review,flights}=world
 const details=[]
 for(const [i,id] of event.ids.entries()){
  const f=flights[id],before=pair.initial.paths[i],after=pair.deterministic.paths[i]
  if(before!==after){
   const notes=[]
   if(f.terminal)notes.push('airport schedule')
   const diff=Math.round(after[0][0]-before[0][0])
   if(diff)notes.push('start '+(diff>0?'+':'')+diff+' s')
   const a=pair.initial.points[i],b=pair.deterministic.points[i]
   if(a&&b){
    const offset=distance(pos(a),pos(b))
    if(offset>=.01)notes.push(offset.toFixed(2)+' NM from initial position')
    if(a[3]!=null&&b[3]!=null&&Math.abs(a[3]-b[3])>=1)notes.push(fmt(a[3])+' → '+fmt(b[3])+' ft')
   }
   details.push('Solver · '+clean(f.call)+' · '+(notes.join(' · ')||'Revised trajectory'))
  }
 }
 const direct=d=>row.deterministic&&d.ids.every(id=>event.ids.includes(id))&&
  d.start<row.deterministic.end&&row.deterministic.start<d.end
 const decisions=review.decisions.filter(d=>direct(d)||d.status==='accepted'&&event.ids.includes(d.changedId))
 for(const d of decisions){
  const who=d.changedId!=null?' · '+clean(flights[d.changedId].call):''
  details.push('Luna · '+clean(d.status)+who+' · '+clean(d.reason)+(direct(d)?'':' · Related decision on '+calls(world,d)+' at '+time(d.t)+' UTC')+
   (d.passages?.length?'<details><summary>ARTCC references supplied</summary>'+clean(d.passages.join(' · '))+'</details>':''))
 }
 if(row.status==='luna')details.push('The verifier accepted the maneuver. The full-day scan found no matching episode after Luna.')
 return details.map(text=>'<div>'+text+'</div>').join('')
}

export function inspectStudy(world,{study:{row,event},population},focus){
 const pair=studyPair(world,event),stage=stageOf(row,event)
 let reference=stage==='initial'?'initial':row.status==='luna'?'deterministic':'initial'
 const box=document.createElement('section')
 box.className='studyDetail'
 const separation=([a,b])=>!a||!b?'<td colspan="2">Outside track time</td>':
  '<td>'+distance(pos(a),pos(b)).toFixed(3)+'</td><td>'+(a[3]==null||b[3]==null?'Ground':fmt(Math.abs(a[3]-b[3])))+'</td>'
 box.innerHTML='<div class="row"><b>'+outcome(row)+'</b><span class="space"></span><a href="#conflicts">Back to list</a></div>'+
  '<h3>'+calls(world,event)+'</h3><small>'+studyScopes[population]+' · '+stages[stage]+' · '+time(event.t)+' UTC</small>'+
  '<p>Closest approach '+event.horizontal.toFixed(3)+' NM / '+fmt(event.verticalFt)+' ft · Limits '+event.h+' NM / '+fmt(event.v)+' ft'+
  (row.change?'<br>'+change(row):'')+'</p>'+
  '<table><thead><tr><th>At this UTC</th><th>NM</th><th>ft</th><th>Episode</th></tr></thead><tbody>'+
  Object.entries(pair).map(([key,p])=>'<tr><td>'+stages[key]+'</td>'+separation(p.points)+'<td>'+(row[key]?'Yes':'—')+'</td></tr>').join('')+
  '</tbody></table><small>Spacing is sampled at the selected time. An episode can overlap across stages even if its closest time shifts.</small>'+
  '<div class="row"><label>Dashed paths <select aria-label="Comparison paths"><option value="initial">Initial</option><option value="deterministic">Solver</option><option value="">Off</option></select></label>'+
  '<button>Recenter</button></div><small>Solid green paths show the final plan. Blue circles follow the comparison tracks.</small>'+
  '<div class="studyNotes">'+explanation(world,row,event,pair)+'</div>'
 $('detail').prepend(box)
 $('detail').scrollTop=0
 const select=box.querySelector('select')
 select.value=reference
 const center=()=>focus([...pair.combined.points,...(pair[reference]?.points||[]),...pair[stage].points].filter(Boolean))
 select.onchange=()=>{reference=select.value;center()}
 box.querySelector('button').onclick=center
 center()
 return (c,xy,t)=>{
  c.save()
  for(const key of ['combined',reference]){
   if(!key)continue
   c.strokeStyle=key==='combined'?'#83c9ac':'#90c5e8'
   c.lineWidth=2
   for(const path of pair[key].paths){
    c.setLineDash(key==='combined'?[]:[7,5])
    c.beginPath()
    for(const r of path)c.lineTo(...xy(r[1],r[2]))
    c.stroke()
    const r=sample(path,t)
    if(!r||key==='combined')continue
    c.setLineDash([]);c.beginPath();c.arc(...xy(r[1],r[2]),19,0,Math.PI*2);c.stroke()
   }
  }
  c.restore()
 }
}
