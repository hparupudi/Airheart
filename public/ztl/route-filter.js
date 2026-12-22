import {$,fmt,put} from '../workspace.js'
import {categories,defaults,matches,coverage} from './coverage.js'

export function routeFilter(world,archive,onChange){
 const {flights,airports}=world
 let legs=[],estimates=true
 const evidence={...archive,military:new Set(archive.military)}
 const dialog=$('routesDialog'),form=$('routeForm'),buttons=[$('routeFilter'),$('routeFilter').cloneNode(true)]
 buttons[1].id='trafficFilter'
 $('flightState').after(buttons[1])
 let settings=defaults(),visible=[],ids=new Set()
 const boxes=Object.entries(categories).map(([key,name])=>{
  const label=document.createElement('label'),input=document.createElement('input')
  input.type='checkbox';input.value=key
  label.append(input,name);$('groups').append(label)
  return input
 })
 function read(){
  return {estimates:$('estimates').checked,scope:$('routeScope').value,groups:boxes.filter(b=>b.checked).map(b=>b.value)}
 }
 function preview(){
  const next=read(),count=legs.filter(f=>matches(f.coverage,next))
  put($('routeCount'),next.groups.length?legCount(count)+' · full day':'Select at least one aircraft group.')
  $('applyRoutes').disabled=!next.groups.length
 }
 function fill(next){
  $('estimates').checked=estimates
  $('routeScope').value=next.scope
  for(const box of boxes)box.checked=next.groups.includes(box.value)
  preview()
 }
 function update(){
  estimates=settings.estimates??true
  visible=legs.filter(f=>matches(f.coverage,settings))
  ids=new Set(visible.flatMap(f=>f.parts.map(p=>p.id)))
  const label={all:'All',complete:'Complete',partial:'Partial'}[settings.scope]
  for(const button of buttons){
   put(button.querySelector('span'),label+' · '+settings.groups.length+'/'+boxes.length)
   button.title='Filter routes and aircraft groups'
   button.setAttribute('aria-label','Filter traffic · '+label+' · '+settings.groups.length+' aircraft groups')
  }
  for(const a of Object.values(airports)){
   a.visibleEvents=a.events?.filter(([,f])=>ids.has(f.id))||[]
  }
  const value=$('airport').value
  $('airport').replaceChildren(new Option('Airport detail',''))
  for(const [id,a] of Object.entries(airports).sort((a,b)=>b[1].visibleEvents.length-a[1].visibleEvents.length))
   $('airport').add(new Option(id+' · '+a.visibleEvents.length,id))
  $('airport').value=value
 }
 function refresh(){
  for(const f of flights)if(!f.coverage||f.changed)f.coverage=coverage(f,world,evidence)
  legs=world.display.legs
  for(const f of legs){
   const c=f.parts[0].coverage
   const complete=f.parts.every(p=>p.coverage.complete)&&(f.parts.length===1||f.side.real.notes.includes('ZTL exit / re-entry'))
   f.coverage={...c,complete,label:f.parts.length===1?c.label:complete?'Multiple crossings':'Fragmented leg'}
  }
  update()
 }
 for(const button of buttons)button.onclick=()=>{fill(settings);dialog.showModal()}
 $('closeRoutes').onclick=()=>dialog.close()
 $('defaultRoutes').onclick=()=>fill(defaults())
 $('allRoutes').onclick=()=>fill({scope:'all',groups:Object.keys(categories)})
 form.onchange=preview
 form.onsubmit=e=>{
  e.preventDefault()
  settings=read();update();dialog.close();onChange()
 }
 refresh()
 return {refresh,estimates:()=>estimates,list:()=>visible,includes:f=>ids.has(f.id)}
}

export function legCount(list){
 return fmt(list.length)+' legs · '+fmt(list.reduce((n,f)=>n+f.parts.length,0))+' segments'
}
