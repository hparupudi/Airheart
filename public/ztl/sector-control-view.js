import {$,clean,fmt} from '../workspace.js'
import {clock} from './sample.js'
import {runControllers,controlledWorld} from './sector-loop.js'

function describe(o){
 const unit=o.kind==='altitude'?'ft':o.kind==='heading'?'°':'kt'
 return o.kind+' '+(o.change>0?'+':'')+o.change+' '+unit
}

export function controlPanel(world,refresh,jump){
 const panel=document.createElement('section')
 panel.id='predictionPanel'
 $('conflictReport').before(panel)
 let revision=0,working=false,key='sim',monitor=null
 const title=()=>key==='real'?'Forecast recorded traffic':'Run predictive control'
 function reset(){
  revision++
  working=false
  monitor=null
  if(world.control){
   for(const [f,path,metrics] of world.control.before){
    f.sim=path
    f.simStats=metrics
   }
   delete world.control
  }
 }
 function display(source,report){
  key=source
  if(working)return
  const result=key==='real'?monitor:world.control
  panel.innerHTML='<h3>Predictive control · 10 min</h3>'
  if(!result){
   panel.innerHTML+='<p>15-second scans · 5 NM / 1,000 ft forecast. '+
    (key==='real'?'Monitoring only. Recorded tracks stay fixed.':'Local experiment on generated paths. Pilot responses change the simulation until restored.')+'</p>'+
    '<button id="predictRun">'+title()+'</button> <span role="status" id="predictStatus"></span>'
   $('predictRun').onclick=()=>start(report)
   return
  }
  const {run,prior}=result
  const stats=run.stats
  panel.innerHTML+='<p>'+fmt(run.alerts.length)+' forecast alerts · '+fmt(run.transfers)+' handoffs. Forecasts include repeat warnings and false alarms.</p>'
  if(key==='sim'){
   panel.innerHTML+='<p>'+fmt(stats.accepted)+' readbacks · '+fmt(stats.completed)+' completed · '+
    fmt(stats.declined+stats.cancelled)+' declined or cancelled · '+fmt(stats.recoveries)+' early returns</p>'+
    '<p>Supported modeled conflicts · '+fmt(prior)+' before · '+(report?fmt(report.roles.conflict)+' after':'rescanning…')+'</p>'+
    '<button id="predictRestore">Restore original paths</button>'
   $('predictRestore').onclick=()=>{reset();refresh()}
  }
  const items=key==='sim'?run.orders:run.alerts
  const details=document.createElement('details')
  details.innerHTML='<summary>'+(key==='sim'?'Controller instructions':'Forecast alerts')+' · '+fmt(items.length)+'</summary>'
  panel.append(details)
  let page=0
  const render=()=>{
   details.querySelector('div')?.remove()
   const div=document.createElement('div')
   const n=Math.max(1,Math.ceil(items.length/10))
   div.innerHTML='<button data-prev>Previous</button> '+(page+1)+' / '+n+' <button data-next>Next</button>'
   div.querySelector('[data-prev]').disabled=!page
   div.querySelector('[data-next]').disabled=page+1>=n
   div.querySelector('[data-prev]').onclick=()=>{page--;render()}
   div.querySelector('[data-next]').onclick=()=>{page++;render()}
   for(const o of items.slice(page*10,page*10+10)){
    const ids=o.ids||[o.id,o.peer],at=o.issued??o.at
    const line=document.createElement('p')
    const calls=ids.map(id=>world.flights[id].call).join(' / ')
    const note=o.ids?'forecast only':describe(o)+' · '+o.status
    line.innerHTML='<button>'+clock(at)+' UTC</button> '+clean(calls)+' · '+clean(note)+
     '<br>First warning '+clock(o.firstWarning??o.at)+' · predicted entry '+clock(o.entry)+
     '<br>'+clean((o.confirmed||o.coordinated||o.desks).join(' / '))+
     (o.replyAt!=null?'<br>Pilot response '+clock(o.replyAt):'')+
     (o.reviewAt!=null?'<br>Reassessed '+clock(o.reviewAt):'')+
     (o.recovery?'<br>Early return '+clock(o.recovery.acknowledged):'')
    const btn=line.querySelector('button')
    btn.disabled=ids.some(id=>{
     const path=world.flights[id][source]
     return at<path[0][0]||at>path.at(-1)[0]
    })
    btn.onclick=()=>jump({ids,t:at,forecast:note},source)
    div.append(line)
   }
   details.append(div)
  }
  render()
 }
 async function start(report){
  const stamp=++revision,source=key
  const run=runControllers(world,source)
  const button=$('predictRun'),status=$('predictStatus')
  working=true
  button.textContent='Cancel forecast'
  button.onclick=()=>{revision++;working=false;display(key,report)}
  let since=0
  try{
   while(stamp===revision){
    const step=run.next()
    if(step.done){
     working=false
     if(source==='real'){
      monitor={run:step.value}
      display(source,report)
     }else{
      const revised=controlledWorld(world,step.value)
      const before=[]
      for(const f of world.flights){
       const path=revised.flights[f.id].sim
       if(path!==f.sim)before.push([f,f.sim,f.simStats,path])
      }
      world.control={run:step.value,before,prior:report.roles.conflict}
      for(const [f,,,path] of before)f.sim=path
      refresh()
     }
     return
    }
    if(performance.now()-since>=30){
     status.textContent=Math.floor(100*step.value)+'% of replay day'
     await new Promise(resolve=>setTimeout(resolve,0))
     since=performance.now()
    }
   }
  }catch(error){
   if(stamp!==revision)return
   console.error(error)
   working=false
   display(source,report)
   if($('predictStatus'))$('predictStatus').textContent='Forecast stopped. Retry locally.'
  }
 }
 return {display,reset,clear(){
  revision++
  working=false
  panel.replaceChildren()
  if(world.control&&$('alertSource').value==='sim')display('sim',null)
 }}
}
