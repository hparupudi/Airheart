// Continuous linear motion in an airport-local tangent plane. The 0.015 NM
// center-to-center radius is an experimental screen, not a separation rule.
const radius=.015
export function motion(a,rows){
 const scale=60*Math.cos(a.p[0]*Math.PI/180),legs=[]
 for(let i=1;i<rows.length;i++){
  const p=rows[i-1],q=rows[i],dt=q[0]-p[0]
  if(dt<=0||p[3]!=null&&q[3]!=null)continue
  legs.push({start:p[0],end:q[0],x:(p[2]-a.p[1])*scale,y:(p[1]-a.p[0])*60,
   u:(q[2]-p[2])*scale/dt,v:(q[1]-p[1])*60/dt})
 }
 return legs
}
export function encounter(a,b){
 const start=Math.max(a.start,b.start),end=Math.min(a.end,b.end)
 if(start>end)return
 const x=a.x+a.u*(start-a.start)-b.x-b.u*(start-b.start)
 const y=a.y+a.v*(start-a.start)-b.y-b.v*(start-b.start)
 const u=a.u-b.u,v=a.v-b.v
 const t=Math.max(0,Math.min(end-start,-(x*u+y*v)/(u*u+v*v||1)))
 if((x+t*u)**2+(y+t*v)**2<radius**2)
  return a.u*b.u+a.v*b.v<-.8*Math.hypot(a.u,a.v)*Math.hypot(b.u,b.v)?'Opposing ground traffic':'Shared surface or junction'
}
export function surfaceIndex(){
 const sites=new Map()
 function visit(id,legs,save){
  if(!sites.has(id))sites.set(id,new Map())
  const bins=sites.get(id)
  for(const leg of legs)for(let j=Math.floor(leg.start/20);j*20<=leg.end;j++){
   if(save){
    if(!bins.has(j))bins.set(j,[])
    bins.get(j).push(leg)
   }else for(const old of bins.get(j)||[]){
    const problem=encounter(leg,old)
    if(problem)return problem
   }
  }
 }
 return {problem:(id,legs)=>visit(id,legs,false),book:(id,legs)=>visit(id,legs,true)}
}

// Link only directly intersecting physical strips, including both directions.
// Reserve the full occupied interval, a conservative proxy for the intersection.
export function dependencies(airports){
 const links=new Map()
 const side=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
 for(const [id,a] of Object.entries(airports)){
  const strips=a.run.map(r=>[r.slice(2,4),r.slice(4,6)])
  for(const [i,[p,q]] of strips.entries())for(let j=0;j<i;j++){
   const [r,s]=strips[j]
   if(side(p,q,r)*side(p,q,s)>0||side(r,s,p)*side(r,s,q)>0)continue
   if([0,1].some(k=>Math.max(p[k],q[k])<Math.min(r[k],s[k])||Math.max(r[k],s[k])<Math.min(p[k],q[k])))continue
   for(const [k,l] of [[i,j],[j,i]]){
    const key=id+'/'+k
    if(!links.has(key))links.set(key,[])
    links.get(key).push(id+'/'+l)
   }
  }
 }
 return links
}

// Try other mapped routes first. An occupied roll cannot be fixed by a
// different parking proxy. Return to the time search for another release.
export function chooseMovement(r,contact,ground,book,surface){
 let fail,surfaceIssue
 for(let v=0;v<10;v++){
  const op=ground(r,contact,v)
  if(!book.free(op.slots)){
   const roll=op.slots[0]
   fail=book.intersects(roll)?'Intersecting runway occupied':'Runway, crossing or estimated parking occupied'
   if(!book.free([roll]))break
  }else{
   fail=surface.problem(r.id,op.legs)
   if(!fail)return {op,surfaceIssue}
   surfaceIssue=fail
  }
  if(v+1>=op.options)break
 }
 return {fail,surfaceIssue}
}
export function releases(retry){
 return [30,60,90,120,180,240,300,420,540,720,...retry?[150,210,270,360,480,600,840,900]:[]]
}
