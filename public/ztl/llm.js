import {horizon,advanceClock} from './pace.js'
import {sample,clock} from './sample.js'
import {applyEntry,groups} from './hybrid.js'
const $=id=>document.getElementById(id)
async function post(endpoint,body){
 const response=await fetch('/api/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 const data=await response.json()
 if(!response.ok)throw Error(data.error||'Request failed')
 return data
}
export async function setup({connected,play,world,compiled,rows,now,pause,refresh,go,remember}){
 const {flights,log}=world,{cases,report}=compiled
 const dialog=$('agents'),history=[]
 $('summary').textContent='Day before and after local resolution · '+['air','surface','runway'].map(k=>k+' '+report.initial[k]+' → '+report.remaining[k]).join(' · ')
 let state={},ready=false,loading=false,session=false,seen=0,timer,failed='',stopping=false
 let bound=Infinity
 const scope=()=>$('scope').value==='day'?0:now()
 const list=()=>$('scope').value==='day'?log:rows()
 function pending(){
  return groups(list(),scope(),cases,world).flat()
 }
 function status(){
  const btn=$('agentButton'),banner=$('job')
  btn.textContent=state.running?'Run '+state.done+'/'+state.total:state.error||failed?'Run error':'Run details'
  if(state.running)$('prepare').open=true
  btn.title='Controller status, stop, and saved decisions'
  banner.hidden=!(state.running||state.error||failed)
  banner.textContent=failed?'Controller disconnected · Retrying…':(state.error?state.error+' · Stopped. Completed decisions are saved.':state.running?
   state.model+' · '+history.length+' saved · '+(Number.isFinite(bound)?'Ready to '+clock(Math.floor(bound))+' UTC · ':'')+(stopping?'Stopping…':'View or stop'):'')
  banner.classList.toggle('error',!!failed||!!state.error)
 }
 function show(reset=false){
  const queue=pending(),event=queue[0]
  $('preview').textContent=event?queue.length+' pending encounters · up to '+queue.length+' API calls. Next '+event.site+' '+event.kind+' at '+clock(event.t)+' UTC.':'No pending escalations for this selection.'
  $('keyState').textContent=failed||state.error||(state.running?state.model+' · '+state.done+' of '+state.total+' processed · '+state.escalated+' API results this run':
   ready?state.model+' · '+(state.stopped?'Stopped. Resume the remaining cases.':'Ready'):'Set OPENAI_API_KEY in api-keys.env to escalate.')
  $('runAgents').disabled=loading||state.running||!ready||!queue.length||!!failed
  $('scope').disabled=!!state.running
  $('stop').hidden=!state.running
  $('stop').disabled=stopping
  $('local').textContent=history.length?'Play saved run':'Play local replay'
  const ok=history.filter(a=>a.ok).length
  const expanded=history.filter(a=>a.version===4)
  const enriched=history.filter(a=>a.context?.revision>=2)
  const usage=history.reduce((sum,a)=>sum+(a.usage?.input||0)+(a.usage?.output||0),0)
  const timings=history.filter(a=>a.totalMs).map(a=>a.totalMs)
  const latency=timings.length?' · '+(timings.reduce((a,b)=>a+b,0)/timings.length/1000).toFixed(1)+' s mean':''
  $('totals').textContent=history.length+' saved · '+ok+' verified changes · '+(history.length-ok)+' unresolved · '+usage.toLocaleString()+' tokens'+latency+
   (enriched.length?' · Traffic context '+enriched.filter(a=>a.ok).length+' accepted of '+enriched.length:expanded.length?' · Expanded controller '+expanded.filter(a=>a.ok).length+' accepted of '+expanded.length:'')
  if(!reset&&seen===history.length)return
  seen=history.length
  const feed=$('audit'),scroll=feed.scrollTop
  feed.replaceChildren()
  let remaining=history.length
  const more=document.createElement('button')
  more.textContent='Show earlier decisions'
  function append(){
   more.remove()
   const bottom=Math.max(0,remaining-60)
   while(remaining>bottom){
    const a=history[--remaining],el=document.createElement('button')
    el.className=a.ok?'pass':'reject'
    el.textContent=clock(a.at)+' · '+a.site+' · '+flights[a.id].call+' · '+a.label+'\n'+a.why+' · '+(a.ok?'Applied':'No change')+'\n'+(a.model||a.source)+(a.context?.revision>=2?' · Traffic context':a.version===4?' · Expanded':a.model?' · Earlier controller':'')+' · '+a.reason+(a.suggestion?'\nProposal · '+a.suggestion:'')
    if(a.actions)for(const action of a.actions){
     const {aircraft,intent,effect,...params}=action
     const args=Object.entries(params).filter(([,v])=>Array.isArray(v)?v.length:v!==false&&v!==0)
      .map(([k,v])=>k+' '+v).join(' · ')
     el.textContent+='\n'+flights[cases[a.key].ids[aircraft]].call+' (aircraft '+aircraft+') · '+effect+' · '+args
    }
    el.onclick=()=>{dialog.close();go(a)}
    feed.append(el)
    if(a.context?.revision>=2){
     const button=document.createElement('button')
     button.className='packet'
     button.textContent='View Luna request · '+a.context.nearby+' nearby · '+a.context.slots+' runway slots'
     button.onclick=()=>openPacket(a)
     feed.append(button)
    }
    if(a.retrieved?.length){
     const link=document.createElement('button')
     link.className='sources'
     link.textContent='FAA sources · '+a.retrieved.length+' retrieved · '+a.citations.length+' cited · '+(a.totalMs/1000).toFixed(1)+' s'
     link.onclick=()=>manuals(a)
     feed.append(link)
    }
   }
   if(remaining)feed.append(more)
  }
  more.onclick=append;append();feed.scrollTop=reset?0:scroll
 }
 async function poll(){
  if(loading)return
  loading=true;clearTimeout(timer)
  try{
   const next=await post('controller/status',{from:history.length})
   for(const entry of next.entries){
    const a=entry.audit,e=cases[a.key]
    function altitudeGap(){
     const [p,q]=e.ids.map(id=>sample(flights[id].sim,e.t))
     return p?.[3]!=null&&q?.[3]!=null?Math.round(Math.abs(p[3]-q[3])):null
    }
    const before=a.model&&a.ok?altitudeGap():null
    applyEntry(entry,world)
    remember?.(entry)
    if(before!=null)a.gap=[before,altitudeGap()]
    history.push(entry.audit)
   }
   if(next.entries.length){log.sort((a,b)=>a[0]-b[0]);refresh();session=true}
   state=next;bound=horizon(next,cases,flights);failed=''
   if(!next.running)stopping=false
  }catch(e){failed=e.message}
  finally{
   loading=false;connected(!failed);status()
   if(dialog.open)show()
   timer=setTimeout(poll,failed?4000:state.running?1200:5000)
  }
 }
 async function open(){
  pause();ready=false;$('prepare').open=!!state.running||!history.length;dialog.showModal();show(true)
  try{ready=(await post('status',{})).ai}catch{ready=false}
  await poll();show()
 }
 $('agentButton').onclick=open
 $('job').onclick=open
 $('scope').onchange=()=>show()
 $('exitAgents').onclick=()=>dialog.close()
 $('local').onclick=()=>{session=true;dialog.close();play()}
 $('stop').onclick=async()=>{
  stopping=true;status();show()
  try{await post('controller/stop',{});await poll()}
  catch(e){stopping=false;failed=e.message;status();show()}
 }
 $('runAgents').onclick=async()=>{
  if(state.running||loading||!ready||failed)return
  const ids=pending().map(e=>e.key)
  if(!ids.length)return
  $('runAgents').disabled=true
  try{
   await post('controller',{ids,confirm:true})
   await poll()
  }catch(e){failed=e.message;status();show()}
 }
 let packetVersion=0
 $('packetClose').onclick=()=>$('packetDialog').close()
 async function openPacket(a){
  const version=++packetVersion
  const body=$('packetBody')
  $('packetDialog').showModal()
  body.textContent='Loading saved request…'
  try{
   const packet=await post('controller/context',{id:a.key})
   if(version!==packetVersion)return
   const input=JSON.parse(packet.input)[0]
   body.replaceChildren()
   const summary=document.createElement('p')
   summary.textContent=clock(a.at)+' UTC · '+a.site+' · '+a.model+' · '+a.usage.input.toLocaleString()+' input tokens. Saved locally. Opening this request makes no model call.'
   body.append(summary)
   for(const [title,value] of [['Decision guide',input.decisionGuide],['Runway openings',input.planning.runways.pairSlots],['Timing and aircraft limits',input.planning.limits],['Nearby traffic',input.details.closestTraffic],['Prior outcomes',input.planning.priorOutcomes],['Instructions',packet.instructions],['Complete input',input],['Original request body',packet]]){
    if(value===undefined)continue
    const section=document.createElement('details'),head=document.createElement('summary'),data=document.createElement('pre')
    head.textContent=title
    section.append(head,data)
    section.ontoggle=()=>{if(section.open&&!data.textContent)data.textContent=typeof value==='string'?value:JSON.stringify(value,null,2)}
    body.append(section)
   }
  }catch(e){if(version===packetVersion)body.textContent=e.message}
 }
 let lookupVersion=0
 const library=$('manualDialog')
 async function manuals(a){
  const version=++lookupVersion
  if(!library.open)library.showModal()
  const box=$('passages')
  box.replaceChildren()
  if(a){
   $('terms').value=''
   box.textContent='Source passages sent to '+a.model+'. Cited passages are marked.'
  }
  try{
   const data=await post('manuals',a?{ids:a.retrieved}:{query:$('terms').value})
   if(version!==lookupVersion)return
   if(!data.passages.length)box.textContent='No matches. Try a paragraph number or different keywords.'
   for(const p of data.passages){
    const link=document.createElement('a'),excerpt=document.createElement('p')
    link.href=p.url;link.target='_blank';link.rel='noopener noreferrer'
    link.textContent=(a?.citations?.includes(p.id)?'Cited · ':'')+p.order+' · '+(p.section||p.heading)+' · PDF p. '+p.page+' ↗'
    excerpt.textContent=p.text
    box.append(link,excerpt)
   }
  }catch(e){if(version===lookupVersion)box.textContent=e.message}
 }
 $('manualSearch').onclick=()=>{library.showModal();$('passages').replaceChildren();$('terms').focus()}
 $('manualClose').onclick=()=>library.close()
 $('lookup').onsubmit=e=>{e.preventDefault();manuals()}
 await poll()
 return {
  get readyUntil(){return bound},
  start(){if(session||state.running)play();else open()},

  advance(t,dt,speed){
   const value=advanceClock(t,dt,bound,speed)
   const label=value>=bound?'Buffering Luna':''
   if($('pace').textContent!==label)$('pace').textContent=label
   return value
  }
 }
}
