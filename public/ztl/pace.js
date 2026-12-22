// The national view integrates aircraft as it runs. Atlanta reads saved paths.
export const defaultSpeed=5
export const speedLimits={atlanta:600,national:120}
export function validSpeed(value,max){
 return Number.isInteger(value)&&value>=1&&value<=max
}

export function playbackControl(view){
 // Stable persisted storage identifier; preserve across the Airheart rebrand.
 const max=speedLimits[view],key='flight-lab.speed.'+view
 let speed=defaultSpeed
 try{
  const stored=Number(localStorage.getItem(key))
  if(validSpeed(stored,max))speed=stored
 }catch{} // Playback still works with browser storage disabled.
 const controls=new Set()
 function render(){
  const rates=new Set([1,5,10,15,20,30,60,120,240,600,speed])
  for(const select of controls){
   if(!select.isConnected){controls.delete(select);continue}
   select.replaceChildren()
   for(const rate of [...rates].sort((a,b)=>a-b)){
    if(rate<=max)select.add(new Option(rate+'×',String(rate)))
   }
   select.add(new Option('Custom…','custom'))
   select.value=String(speed)
   select.title='Playback speed · 1× to '+max+'×'
  }
 }
 function commit(value){
  if(validSpeed(value,max)){
   speed=value
   try{localStorage.setItem(key,String(value))}catch{}
  }
  render()
 }
 function bind(select){
  controls.add(select);render()
  select.onchange=()=>{
   if(select.value!=='custom')return commit(Number(select.value))
   const input=document.createElement('input')
   input.type='number';input.min='1';input.max=String(max);input.step='1';input.required=true
   input.className='customRate';input.value=String(speed)
   input.title='Enter a whole number from 1 to '+max+' and press Enter'
   input.setAttribute('aria-label','Custom speed, 1 to '+max+' times')
   select.hidden=true;select.after(input)
   const finish=(value,focus)=>{
    input.onblur=null;input.remove();select.hidden=false
    commit(value)
    if(focus)select.focus()
   }
   input.onkeydown=e=>{
    if(e.key!=='Enter'&&e.key!=='Escape')return
    e.preventDefault();e.stopPropagation()
    if(e.key==='Escape')finish(speed,true)
    else if(input.reportValidity())finish(input.valueAsNumber,true)
   }
   input.onblur=()=>finish(input.valueAsNumber,false)
   input.focus();input.select()
  }
 }
 return {bind,get speed(){return speed}}
}
// No fixed lead limit. Either aircraft can change from its first simulated point.
export function earliest(event,flights){
 return Math.max(0,Math.min(...event.ids.map(id=>flights[id].sim[0][0])))
}
export function horizon(job,cases,flights){
 if(!job.running||!job.ids?.length)return Infinity
 let bound=Infinity
 for(const key of job.ids.slice(job.done)){
  bound=Math.min(bound,earliest(cases[key],flights))
 }
 return bound
}
// A seek can inspect a later point, but play must wait for its decisions.
export function advanceClock(t,dt,bound,speed=defaultSpeed){
 return Math.max(t,Math.min(t+dt*speed,bound))
}
