// Independent ZTL research routes. Coordinates in degrees, distance in NM.
// The planner consumes endpoint contracts, never an observed polyline.
import {inside,distance,course,smoothPath,gfs} from '../public/engine.js'
const rad=Math.PI/180
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
const inRing=(p,ring)=>inside(p.lon,p.lat,ring)
const xy=(lat,lon)=>({lat,lon,x:lon*49.5,y:lat*60})
const nm=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)

export function network(graph,ring){
 const nodes=new Map()
 for(const n of Object.values(graph.nodes)){
  const [,lat,lon]=n.point
  if(lat<31||lat>38||lon< -89||lon> -79)continue
  const point=xy(lat,lon)
  if(inRing(point,ring))nodes.set(n.id,{...point,name:n.ident,kind:n.kind,edges:[]})
 }
 for(const edge of graph.edges){
  const a=nodes.get(edge.from),b=nodes.get(edge.to)
  if(!a||!b||edge.kind!=='airway'||edge.source_row.AWY_SEG_GAP_FLAG!=='N')continue
  for(const [from,to] of [[a,b],[b,a]])from.edges.push({to,name:edge.airway,low:edge.floor_ft,high:edge.ceiling_ft})
 }
 return {ring,nodes:[...nodes.values()]}
}

// Nominal group profiles: cruise TAS, terminal TAS, ceiling, climb and descent
// limits (feet per second). No type-specific fuel or dispatch claim.
const profiles={
 airliner:[450,145,39000,40,43],cargo:[445,150,39000,38,43],jet:[420,125,41000,42,45],
 light:[140,70,9500,13,15],rotor:[115,55,4500,12,14],other:[210,90,17000,22,25]
}
export function demand(f,c,airports,nav){
 if(!c.complete||c.category==='military'||c.category==='local')return
 const first=f.real.find(r=>r[3]!=null),last=f.real.at(-1)
 if(!first)return
 const dep=c.from!=='ZTL',arr=c.to!=='ZTL'
 const field=id=>{const [lat,lon,z]=airports[id].p;return {...xy(lat,lon),z,name:id}}
 const a=dep?field(c.from):{...xy(first[1],first[2]),z:first[3],name:'Entry'}
 const b=arr?field(c.to):{...xy(last[1],last[2]),name:'Exit'}
 const length=nm(a,b)
 if(length<3)return
 let [tas,slow,ceiling,up,down]=profiles[c.category]
 if(/^(B350|BE20|BE9L|PC12|TBM.|AT73|DH8.|SF34|B190|C208|SW4)$/.test(f.type))
  [tas,slow,ceiling,up,down]=[255,95,24000,24,27]
 if(!dep){
  ceiling=Math.max(ceiling,a.z)
  if(first[4]>tas*1.4)tas=Math.min(500,first[4])
 }
 const remote=nav.airports[f.dest[0]]
 const remaining=!arr&&remote?nm(b,xy(...remote)):Infinity
 const cruise=dep?Math.min(ceiling,Math.max(3500,Math.floor((length+(Number.isFinite(remaining)?remaining:180))*140/1000)*1000)):
  Math.min(ceiling,Math.max(a.z,Math.min(ceiling,Math.round(length*125/1000)*1000)))
 if(!arr)b.z=Math.min(cruise,remaining*290+(remote?.[2]||0),a.z+length*240)
 return {id:f.id,hex:f.hex,start:first[0],a,b,dep,arr,tas,slow,ceiling,up,down,cruise,length,
  entrySpeed:!dep?first[4]:null}
}

// Shortest paths on an acyclic corridor graph. Each link makes forward
// progress. Published adjacency earns a preference over modeled DCT links.
// Side bias gives alternative corridors when the central route is occupied.
export function route(d,net,side=0){
 const {a,b,length:L}=d
 if(L<12)return [a,b]
 const ux=(b.x-a.x)/L,uy=(b.y-a.y)/L
 const width=Math.min(46,Math.max(6,L*.24)),margin=Math.min(7,L*.18)
 const rows=[{p:a,s:0,v:0,cost:0}]
 for(const p of net.nodes){
  const x=p.x-a.x,y=p.y-a.y,s=x*ux+y*uy,v=y*ux-x*uy
  if(s<margin||s>L-margin||Math.abs(v)>width||Math.abs(v)>Math.min(s,L-s)*.85)continue
  if(!p.edges.length&&Math.abs(v-side*Math.sin(Math.PI*s/L)*width*.6)>Math.min(width,7))continue
  rows.push({p,s,v,cost:Infinity})
 }
 rows.sort((m,n)=>m.s-n.s)
 const end={p:b,s:L,v:0,cost:Infinity}
 rows.push(end)
 const maxLeg=Math.max(42,Math.min(90,L*.55))
 for(let i=1;i<rows.length;i++){
  const r=rows[i]
  for(let j=i-1;j>=0;j--){
   const q=rows[j],ds=r.s-q.s
   if(ds>maxLeg+35)break
   if(ds<Math.min(6,margin)||!Number.isFinite(q.cost)||(!j&&r===end))continue
   const dv=r.v-q.v
   if(Math.abs(dv)>ds*.95)continue
   const len=Math.hypot(ds,dv)
   const edge=q.p.edges?.find(e=>e.to===r.p&&d.cruise>=e.low&&d.cruise<=e.high)
   if(!edge&&len>maxLeg)continue
   const turn=Math.abs(Math.atan2(dv,ds)-(q.angle??Math.atan2(dv,ds)))
   if(turn>1.05)continue
   const bias=Math.abs((q.v+r.v)/2-side*width*.55*Math.sin(Math.PI*(q.s+r.s)/(2*L)))
   const cost=q.cost+len*(edge ? .84 : 1)+turn*turn*9+1.4+ds*bias/width*(side ? .32 : .09)
   if(cost>=r.cost)continue
   r.cost=cost;r.prev=q;r.angle=Math.atan2(dv,ds);r.edge=edge
  }
 }
 if(!end.prev)return L<42?[a,b]:null
 const points=[]
 for(let r=end;r;r=r.prev)points.push({...r.p,link:r.edge})
 return points.reverse()
}

export function guide(points,d,ring){
 if(!points)return
 const nodes=points.map(p=>[0,p.lat,p.lon,0,d.tas])
 const parts=smoothPath(nodes),line=[{...d.a,s:0}],fixes=[]
 let s=0
 for(let i=1;i<parts.length;i++){
  for(const p of parts[i]){
   const prev=line.at(-1),len=distance(prev,p)
   if(len<.00001)continue
   const n=Math.ceil(len/2)
   for(let j=1;j<=n;j++){
    const lat=prev.lat+(p.lat-prev.lat)*j/n,lon=prev.lon+(p.lon-prev.lon)*j/n
    const point={lat,lon,s:s+len*j/n}
    if(!inRing(point,ring))return
    line.push(point)
   }
   s+=len
  }
  const p=points[i]
  if(i<points.length-1)fixes.push({p,s,index:line.length-1})
 }
 if(s>d.length*1.32||s<2)return
 // Keep fix crossings, and enough samples to depict turns without storing
 // dozens of near-coincident interpolation points at each tangent.
 const kept=[line[0]],indices=new Set(fixes.map(q=>q.index))
 for(let i=1;i<line.length;i++){
  const p=line[i]
  if(!indices.has(i)&&i<line.length-1&&p.s-kept.at(-1).s<.42)continue
  if(indices.has(i))fixes.find(q=>q.index===i).at=kept.length
  kept.push(p)
 }
 return {line:kept,fixes,length:s}
}

export function trajectory(d,g,frames,{level=0,speed=1,delay=0,side=0}={}){
 if(!g||(!d.dep&&delay))return
 const {line,fixes,length}=g,{a,b}=d
 const top=clamp(d.cruise+level,Math.max(a.z,b.z),d.ceiling)
 const airspeed=d.tas*speed
 let t=d.start+delay
 const path=[],z=[],v=[],head=[]
 for(let i=0;i<line.length;i++){
  const p=line[i],rem=length-p.s
  // Nominal climb and descent cones, then exact time-domain rate limiting.
  z[i]=Math.min(top,a.z+p.s*d.up*3000/airspeed,b.z+rem*d.down*3000/airspeed)
  const terminal=Math.min(d.dep?p.s:Infinity,d.arr?rem:Infinity)
  v[i]=Math.min(p.limit??Infinity,airspeed,240+Math.max(0,z[i]-9000)*.014,d.slow+terminal*6)
  head[i]=i===line.length-1?head[i-1]:course(p,line[i+1])
 }
 z[0]=a.z
 // Start slowing before reaching the terminal speed target.
 for(let i=line.length-2;i>=0;i--){
  v[i]=Math.min(v[i],Math.sqrt(v[i+1]**2+9000*(line[i+1].s-line[i].s)))
 }
 // Integrate ground speed with the archived forecast, using the local
 // crosswind component and acceleration/deceleration bounds.
 for(let i=0;i<line.length;i++){
  const p=line[i],h=head[i]*rad
  const [u,w]=gfs(frames,{...p,alt:z[i]},1794528000+t)
  const cross=u*Math.cos(h)-w*Math.sin(h)
  if(Math.abs(cross)>=v[i])return
  let gs=Math.sqrt(v[i]**2-cross**2)+u*Math.sin(h)+w*Math.cos(h)
  if(!i&&d.entrySpeed>0)gs=d.entrySpeed
  if(i){
   const ds=p.s-line[i-1].s,prev=path[i-1][4]
   gs=clamp(gs,Math.sqrt(Math.max(0,prev**2-10800*ds)),Math.sqrt(prev**2+10800*ds))
   if(gs<25)return
   const dt=7200*ds/(gs+prev)
   t+=dt
   z[i]=clamp(z[i],z[i-1]-dt*d.down,z[i-1]+dt*d.up)
  }
  if(t>=86400||gs<25||gs>685)return
  path.push([+t.toFixed(3),+p.lat.toFixed(6),+p.lon.toFixed(6),z[i],+gs.toFixed(1),+head[i].toFixed(1)])
 }
 // Backward pass preserves the arrival constraint without an instantaneous descent.
 if(d.arr&&path.at(-1)[4]>d.slow+80)return
 if(d.arr)path.at(-1)[3]=b.z
 for(let i=path.length-2;i>=0;i--){
  const dt=path[i+1][0]-path[i][0]
  if(dt<=0||dt>100)return
  path[i][3]=clamp(path[i][3],path[i+1][3]-dt*d.up,path[i+1][3]+dt*d.down)
 }
 if(Math.abs(path[0][3]-a.z)>1)return
 for(let i=0;i<path.length;i++){
  const p=path[i]
  p[3]=Math.round(p[3])
  if(!p.every(Number.isFinite)||p[3]<0)return
  if(!i)continue
  const prev=path[i-1],dt=p[0]-prev[0]
  const turn=Math.abs((p[5]-prev[5]+540)%360-180)*rad
  if(turn*prev[4]*.514444>dt*9.81*Math.tan(35*rad))return
  if(Math.abs(p[4]-prev[4])>dt*1.5+.11)return
 }
 const route=fixes.map(({s,p,at},i)=>{
  const e=p.link
  const linked=e&&path.slice(fixes[i-1].at,at+1).every(r=>r[3]>=e.low&&r[3]<=e.high)
  return [+s.toFixed(2),p.name,p.lat,p.lon,linked?e.name:'DCT']
 })
 return {path,route,level,speed,delay,side,nm:+length.toFixed(2)}
}
