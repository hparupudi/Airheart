// Replay paths are replaced as units. Keep an immutable copy for the async
// reader so even an in-place edit cannot move an already running scan.
const paths=new WeakMap(),bindings=new WeakMap()
let next=0
function same(rows,copy){
 if(rows.length!==copy.length)return false
 for(let i=0;i<rows.length;i++){
  const a=rows[i],b=copy[i]
  if(a.length!==b.length||a.breakBefore!==b.breakBefore)return false
  for(let j=0;j<a.length;j++)if(!Object.is(a[j],b[j]))return false
 }
 return true
}
function revision(rows){
 const old=paths.get(rows)
 if(old&&same(rows,old.data))return old
 const data=Object.freeze(rows.map(p=>{
  const q=p.slice()
  if(p.breakBefore!==undefined)q.breakBefore=p.breakBefore
  return Object.freeze(q)
 }))
 const current=Object.freeze({id:++next,data})
 paths.set(rows,current)
 return current
}
function freeze(value){
 if(value&&typeof value==='object'&&!Object.isFrozen(value)){
  Object.freeze(value)
  for(const v of Object.values(value))freeze(v)
 }
 return value
}
export function replaySnapshot(world){
 const versions=[],flights=world.flights.map(f=>{
  const real=revision(f.real),sim=f.sim===f.real?real:revision(f.sim)
  const pathRevisions=Object.freeze({real:real.id,sim:sim.id})
  versions.push([f.id,real.id,sim.id,f.simSource])
  return {...f,real:real.data,sim:sim.data,pathRevisions}
 })
 // A record remains bound to the paths first seen with it. After an edit,
 // publish fresh evidence rather than carrying a previous clearance forward.
 const records=(world.separationEvidence||[]).map(r=>{
  const binding=JSON.stringify([r.side,r.ids,r.ids?.map?.(i=>flights[i]?.pathRevisions[r.side])])
  if(!bindings.has(r))bindings.set(r,binding)
  return bindings.get(r)===binding?r:{...r,verified:false,stale:true}
 })
 const evidence=freeze(structuredClone(records))
 return {key:JSON.stringify([versions,evidence]),world:{...world,flights,separationEvidence:evidence}}
}
