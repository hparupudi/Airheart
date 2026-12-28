// Research configuration only. Never infer an operational clearance from a volume.
import {inside} from '../engine.js'
import {geography} from './geography.js'
import {ends} from './runway-reference.js'
import {charts} from './sector-volumes.js'
export const hubs={KATL:'A80',KCLT:'CLT'}
const rad=Math.PI/180
const axes=Object.keys(hubs).flatMap(hub=>Object.entries(ends).filter(([k])=>k.startsWith(hub+' ')).map(([key,r])=>({
 hub,name:key.split(' ')[1],lat:r[5]??r[1],lon:r[6]??r[2],heading:r[3],strip:r[0]
})))
export const delta=(p,q)=>[60*(p[1]-q[1]),60*(p[2]-q[2])*Math.cos(q[1]*rad)]
export const nm=(p,q)=>Math.hypot(...delta(p,q))
export function projection(p,axis){
 const [y,x]=delta(p,[0,axis.lat,axis.lon]),a=axis.heading*rad
 return {along:-y*Math.cos(a)-x*Math.sin(a),cross:x*Math.cos(a)-y*Math.sin(a)}
}
export function finalAxis(p,hub){
 if(!p||!Number.isFinite(p[3])||!Number.isFinite(p[5]))return
 const candidates=[]
 for(const a of axes){
  if(a.hub!==hub||Math.abs((p[5]-a.heading+540)%360-180)>12)continue
  const {along,cross}=projection(p,a)
  if(along>0&&along<=12&&Math.abs(cross)<.12)candidates.push({axis:a,along,cross})
 }
 return candidates.length===1?candidates[0]:undefined
}
const bounds=charts.map(v=>{
 const y=v.ring.map(p=>p[0]),x=v.ring.map(p=>p[1])
 return {...v,n:Math.max(...y),s:Math.min(...y),w:Math.min(...x),e:Math.max(...x)}
})
// Residual cells are Voronoi regions clipped to the replay footprint,
// with independent anchor sets by altitude. They have no FAA designators.
const anchors=[
 ['KATL','KCLT','KTYS','KGSP','KBHM','KMGM','KMCN','KAGS','KCHA','KAVL','KCSG'],
 ['KATL','KCLT','KTYS','KBHM','KMGM','KMCN','KAGS','KCHA'],
 ['KATL','KCLT','KBHM','KTYS','KAGS']
]
export function centerSector(p,world){
 const [,y,x,z]=p
 if(![y,x,z].every(Number.isFinite)||z<0||z>60000||!inside(x,y,world.ring))return 'External'
 const hits=bounds.filter(v=>v.floor<=z&&z<v.top&&y>=v.s&&y<=v.n&&x>=v.w&&x<=v.e&&inside(x,y,v.ring))
 if(hits.length===1)return 'ZTL '+hits[0].id
 const layer=z>=35000?2:z>=24000?1:0
 let id,dist=Infinity
 for(const airport of anchors[layer]){
  const field=world.airports[airport]
  if(!field)continue
  const d=nm(p,[0,...field.p])
  if(d<dist){id=airport;dist=d}
 }
 return id?'Model '+id+' '+['low','high','upper'][layer]:'External'
}
export function sectorAt(f,p,world){
 const site=geography(f,p,world.airports)
 if(!site)return 'External'
 const [kind,id]=site
 if(kind==='ARTCC')return id.startsWith('ZTL ')?centerSector(p,world):id+' Center'
 if(kind==='Ground'||kind==='Tower'||kind==='Advisory')return id+' '+kind
 const hub=id==='A80'?'KATL':id==='CLT'?'KCLT':null
 if(!hub)return id+' '+kind
 const field=world.airports[hub].p,d=nm(p,[0,...field])
 if(d>35||p[3]>14000)return id+' Approach'
 const axis=finalAxis(p,hub)
 if(axis&&p[3]<field[2]+4800)return hub+' Final'
 const [dy,dx]=delta(p,[0,...field]),a=p[5]*rad
 return hub+(dy*Math.cos(a)+dx*Math.sin(a)>0?' Departure':' Approach')
}
export const hubOf=position=>{
 const site=position?.split(' ')[0]
 return Object.hasOwn(hubs,site)?site:site==='A80'?'KATL':site==='CLT'?'KCLT':null
}
