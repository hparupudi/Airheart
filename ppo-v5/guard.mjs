// Offline fleet shield. No schedule, future samples or verifier outputs enter either actor.
import {controlledWorld,guardRevision} from './environment.mjs'
import {noHarm} from './world.mjs'
function realized(f,o){
 if(!f.demand||f.terminal||o.end>f.sim.at(-1)[0])return
 const path=controlledWorld({flights:[f]},{orders:[{...o,confirmed:true}]}).flights[0].sim
 for(let j=1;j<path.length;j++){
  const q=path[j],p=path[j-1]
  if(q[0]<o.start||p[0]>o.end)continue
  const dt=q[0]-p[0]
  if(dt<=0||!q.every(Number.isFinite)||q[3]<7000||q[3]>43000||q[4]<130||q[4]>610||
   Math.abs(q[3]-p[3])>45*dt+1||Math.abs(q[4]-p[4])>1.5*dt+.11||
   Math.abs((q[5]-p[5]+540)%360-180)*Math.PI/180*p[4]*.514444>dt*9.81*Math.tan(35*Math.PI/180)+.01)return
 }
 return path
}
function union(list){
 const seen=new Set()
 return list.filter(e=>{
  const key=e.ids.join('/')+'@'+e.start+'-'+e.end
  if(seen.has(key))return false
  seen.add(key)
  return true
 })
}
export function commit(env,proposal,edited){
 const {world,index,narrow}=env,{flights,separationPolicy:policy}=world
 const edits=[]
 for(const o of proposal.orders){
  if(!o)continue
  const f=flights[o.id],path=realized(f,o)
  if(!path)return {reason:'profile'}
  edits.push({f,path,old:f.sim})
 }
 const probe=(floor,scenario=policy,cont=false)=>union(edits.flatMap(({f})=>index.scan(f,f.sim,floor,scenario,cont)))
 const before=probe(-Infinity)
 const target=before.find(e=>e.ids.every(i=>proposal.ids.includes(i))&&e.end>proposal.now+15&&e.start<proposal.now+600)
 if(!target)return {reason:'noTarget'}
 const high=probe(10000),guard=probe(-Infinity,policy.guard,true)
 let accepted=false
 try{
  // Stage both changes before testing. Roll back both on any failure.
  for(const {f,path} of edits){f.sim=path;index.commit(f,path)}
  const after=probe(-Infinity)
  if(!noHarm(before,after,target)||!noHarm(high,probe(10000))||
     !noHarm(guard,probe(-Infinity,policy.guard,true),target))return {reason:'fleet'}
  for(const {f,path,old} of edits){
   // guardRevision expects the old ownship and the current neighbors.
   // Check the edited pair jointly via the continuous guard scans above.
   const own={...f,sim:old}
   const view=narrow?narrow(path,edited.keys()):flights
   const surrounding={*[Symbol.iterator](){for(const g of view)if(!edits.some(e=>e.f===g))yield g}}
   if(guardRevision({flights:surrounding,separationPolicy:policy},own,path,target))return {reason:'guard'}
  }
  for(const {f,old} of edits)if(!edited.has(f.id))edited.set(f.id,old)
  accepted=true
  return {reason:'accepted',removed:before.length-after.length}
 }finally{
  if(!accepted)for(const {f,old} of edits){f.sim=old;index.commit(f,old)}
 }
}
