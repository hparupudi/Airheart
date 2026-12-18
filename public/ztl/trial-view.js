import {snapshot,neighbors,score} from './trial.js'
import {clock} from './sample.js'
import {severity} from './benchmark.js'
const $=id=>document.getElementById(id)
const safe=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const fmt=n=>Math.round(n).toLocaleString('en-US')
const key='ZTL-20261113-profile-trials-v1'
export function trialView(bank){
 const box=$('trialPanel')
 let answers={},index=0,loaded=false
 try{answers=JSON.parse(localStorage.getItem(key)||'{}')||{}}catch{}
 function render(){
  const trials=bank.trials
  if(!trials.length){box.textContent='No saved Luna airborne profile cases are available for paired trials.';return}
  if(!loaded){index=Math.max(0,trials.findIndex(t=>!answers[t.e.key]));loaded=true}
  const trial=trials[index],{e}=trial,w=bank.branch(trial),pair=e.ids.map(i=>w.flights[i])
  const names=pair.map(f=>safe(f.call))
  const completed=trials.map(t=>answers[t.e.key]).filter(Boolean)
  const summary=k=>completed.filter(a=>a[k].alerts===0).length
  const answer=answers[e.key]
  const status=completed.length?completed.length+' paired trials · Zero pair alerts in window · You '+summary('human')+' · Luna '+summary('ai'):'Awaiting first human decision'
  const near=neighbors(e,w)
  const head='<div class="benchTools row"><label>Saved profile case<select id="caseNumber">'+trials.map((t,i)=>'<option value="'+i+'">'+(i+1)+' · '+clock(t.e.t)+' · '+safe(t.e.site)+(answers[t.e.key]?' ✓':'')+'</option>').join('')+'</select></label><span>'+status+'</span><span class="space"></span><button id="nextTrial">Next case</button></div>'+
    '<h3>'+names.join(' / ')+' · '+safe(e.kind)+' · '+safe(e.site)+'</h3>'+
    '<p>Simulated exercise only. Both branches start from the same traffic snapshot before this escalation, including earlier verified maneuvers. Luna’s choice stays hidden until you submit. Your first answer is saved in this browser.</p>'
  const rows=[]
  for(const offset of [...new Set([-180,-90,-30,0,e.end-e.t,e.end-e.t+90])]){
   const s=snapshot(e,w,offset)
   if(!s)continue
   rows.push('<tr><td>'+clock(s.t)+(offset===0?' · onset':'')+'</td>'+s.points.map(p=>'<td>'+fmt(p[3])+' ft · '+fmt(p[4])+' kt · '+fmt(p[5])+'°</td>').join('')+'<td>'+s.h.toFixed(2)+' NM · '+fmt(s.bearing)+'°</td><td>'+fmt(Math.abs(s.v))+' ft</td></tr>')
  }
  box.innerHTML=head+'<div class="scrollTable"><table><tr><th>UTC</th><th>'+names[0]+'</th><th>'+names[1]+'</th><th>Range · Bearing</th><th>Vertical</th></tr>'+rows.join('')+'</table></div>'+
   '<details><summary>'+near.length+' other aircraft within 25 NM at onset</summary><p>'+near.map(o=>safe(o.call)+' · '+o.h.toFixed(1)+' NM · '+fmt(o.p[3])+' ft · '+fmt(o.p[4])+' kt · '+fmt(o.p[5])+'°').join('<br>')+'</p></details><div id="decision"></div>'+
   '<p>Both profiles run through the same trajectory generator and verifier. A rejected proposal leaves the starting path unchanged. Count continuous pair alerts from six minutes before onset through ten minutes after the flagged interval, clipped to coverage. Use the original 5 NM escalation screen and altitude-dependent vertical limits. Secondary traffic is checked by the verifier.</p>'+
   '<p>Only saved airborne profile proposals are eligible. This exercise measures your choices on selected cases. The archived model had different briefing materials and may have had access to more context. No new model requests are made.</p>'
  $('caseNumber').value=String(index)
  $('caseNumber').onchange=()=>{index=+$('caseNumber').value;render()}
  $('nextTrial').onclick=()=>{index=(index+1)%trials.length;render()}
  if(answer){
   const row=(label,r)=>'<tr><td>'+label+'</td><td>'+safe(r.why)+'</td><td>'+r.alerts+'</td><td>'+r.duration.toFixed(1)+' s</td><td>'+(severity[r.worst]||'Clear')+'</td></tr>'
   const describe=actions=>actions.map(a=>names[a.aircraft]+' · '+a.altitudeFt+' ft · '+a.speedKt+' kt · '+a.turnDeg+'° · '+a.startSec+' s start · '+(a.durationSec?a.durationSec+' s':'to exit')+(a.level?' · level':'')).join('<br>')||'Maintain profile'
   $('decision').innerHTML='<h3>Paired result</h3><div class="scrollTable"><table><tr><th>Branch</th><th>Verifier</th><th>Alerts</th><th>Time inside</th><th>Worst</th></tr>'+row('Starting path',answer.base)+row('You',answer.human)+row('Luna',answer.ai)+'</table></div><p><b>You</b><br>'+safeActions(answer.actions)+'</p><p><b>Luna</b><br>'+describe(trial.actions)+'</p>'+(answer.unsaved?'<p>Private storage unavailable. Scores are session only.</p>':'')
   function safeActions(actions){return describe(actions.map(a=>({...a,aircraft:+a.aircraft,altitudeFt:+a.altitudeFt,speedKt:+a.speedKt,turnDeg:+a.turnDeg,startSec:+a.startSec,durationSec:+a.durationSec})))}
   return
  }
  $('decision').innerHTML='<form id="trialForm"><h3>Choose your simulated profile changes</h3><p>Enter signed changes. Start times are seconds relative to onset. Leave the three changes at zero to maintain a profile. Duration zero holds an altitude offset through airborne exit.</p>'+
   pair.map((f,i)=>'<div class="row benchTools"><b>'+names[i]+'</b>'+[['altitudeFt','Δ ft',0],['speedKt','Δ kt',0],['turnDeg','Δ degrees',0],['startSec','Start s',-90],['durationSec','Duration s',e.end-e.t+180]].map(([k,label,value])=>'<label>'+label+'<input required type="number" name="'+k+i+'" step="1" value="'+value+'"></label>').join('')+'<label>Level<input type="checkbox" name="level'+i+'"></label></div>').join('')+'<button id="scoreTrial">Submit and reveal Luna</button></form>'
  $('trialForm').onsubmit=async event=>{
   event.preventDefault()
   const form=new FormData(event.currentTarget),actions=[]
   for(const i of [0,1]){
    const a={aircraft:i,effect:'profile',intent:'Offline trial',delaySec:0,via:[],level:form.has('level'+i)}
    for(const k of ['startSec','durationSec','altitudeFt','speedKt','turnDeg'])a[k]=Number(form.get(k+i))
    if(a.altitudeFt||a.speedKt||a.turnDeg)actions.push(a)
   }
   $('scoreTrial').disabled=true
   try{
    const [base,human,ai]=await Promise.all([[],actions,trial.actions].map(a=>score(e,w,a)))
    answers[e.key]={actions,base,human,ai}
    try{localStorage.setItem(key,JSON.stringify(answers))}catch{answers[e.key].unsaved=true}
    render()
   }catch(err){$('decision').textContent='Unable to score trial. '+err.message}
  }
 }
 return render
}
