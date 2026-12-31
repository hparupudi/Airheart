// Broad phase for training only, explicitly including all edits. Airheart's indexed reservations retain all flights.
// Offer guardRevision all potentially overlapping tracks, plus any malformed track. Only the
// proposed path can cause a guard rejection. Previous geometry is checked for every included pair.
export function guardCandidates(flights){
 const bins=new Map(),always=new Set()
 function visit(path,fn){
  for(let i=1;i<path.length;i++){
   const p=path[i-1],q=path[i]
   if(![...p.slice(0,3),...q.slice(0,3)].every(Number.isFinite)||q[0]<=p[0]||
    Math.abs(p[1])>55||Math.abs(q[1])>55||[p,q].some(x=>x[3]!=null&&!Number.isFinite(x[3])))return false
   for(let t=Math.floor(p[0]/60);t<=Math.floor(q[0]/60);t++){
    fn(t,Math.min(p[1],q[1]),Math.max(p[1],q[1]),Math.min(p[2],q[2]),Math.max(p[2],q[2]))
   }
  }
  return true
 }
 for(const f of flights){
  let last
  const ok=visit(f.sim,(t,s,n,w,e)=>{
   if(last?.t!==t){
    if(!bins.has(t))bins.set(t,[])
    last={t,s,n,w,e,f}
    bins.get(t).push(last)
   }else{
    last.s=Math.min(last.s,s);last.n=Math.max(last.n,n)
    last.w=Math.min(last.w,w);last.e=Math.max(last.e,e)
   }
  })
  if(!ok)always.add(f)
 }
 return (path,edited)=>{
  const nearby=new Set(always)
  for(const id of edited)nearby.add(flights[id])
  // 0.4 degrees in either axis exceeds the 10 NM outer limit even at 55 degrees.
  const ok=visit(path,(t,s,n,w,e)=>{
   for(const b of bins.get(t)??[]){
    if(b.s<=n+.4&&b.n>=s-.4&&b.e>=w-.4&&b.w<=e+.4)nearby.add(b.f)
   }
  })
  if(!ok)return flights
  const view=Object.create(flights)
  view[Symbol.iterator]=()=>[...nearby].sort((a,b)=>a.id-b.id).values()
  return view
 }
}
