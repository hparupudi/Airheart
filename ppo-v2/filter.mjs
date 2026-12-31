// Screen for repeated local geometry without consulting verifier outcomes.
// Require time and horizontal position to match on the independent route for every
// available sample of both aircraft. Ignore altitude and the menus to err on the
// side of excluding too many rows. Include all segments of the same address.
import {setup,packed} from './world.mjs'
export function geometryFilter(anonymous){
 const {flights}=setup('standardized'),paths=new Map(packed('initial').paths)
 const groups=[]
 for(const [id,number] of anonymous.entries()){
  groups[number]=flights[id].siblings.map(f=>paths.get(f.id)??f.fleet.path??f.real)
 }
 function contains(path,[t,y,x]){
  // Round-off allowances for 0.1 second UTC and 5 decimal degree coordinates.
  for(let j=1;j<path.length;j++){
   const a=path[j-1],b=path[j]
   const lo=Math.max(a[0],t-.050001),hi=Math.min(b[0],t+.050001)
   if(hi<lo)continue
   if(b[0]===a[0])return true
   function possible(k,v){
    const slope=(b[k]-a[k])/(b[0]-a[0])
    const u=a[k]+(lo-a[0])*slope,w=a[k]+(hi-a[0])*slope
    return v>=Math.min(u,w)-.0000051&&v<=Math.max(u,w)+.0000051
   }
   if(possible(1,y)&&possible(2,x))return true
  }
  return false
 }
 return c=>c.groups.every((n,i)=>groups[n].some(p=>c.packet.aircraft[i].states.every(s=>s===null||contains(p,s))))
}
