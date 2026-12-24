// Three-dimensional, time-aware airspace lookup. Missing E/G polygons do not
// become Class G. Class F is not used in the United States.
import {memberships} from './geography.js'
export const classes=['A','B','C','D','E','G','UNKNOWN']
const rank={B:5,C:4,D:3,E:2,G:1,A:6,UNKNOWN:0}
export function lookup(point,{terrainFt=null}={}){
 if(!point||!Number.isFinite(point[1])||!Number.isFinite(point[2]))
  return result('UNKNOWN','Position missing',{coverage:'missing'})
 const [t,lat,lon,alt]=point
 if(!Number.isFinite(alt))return result('UNKNOWN','Altitude missing',{coverage:'missing',t,lat,lon})
 if(alt>=18000&&alt<=60000)return result('A','Class A from 18,000 ft MSL through FL600',
  {t,lat,lon,alt,floor:18000,ceiling:60000,reference:'MSL',coverage:'national-default',source:'AIM 3-2-2 / 14 CFR 71.33'})
 if(alt>60000)return result('E','Airspace above FL600 is Class E',
  {t,lat,lon,alt,floor:60000,reference:'MSL',coverage:'national-default',source:'AIM 3-2-6'})
 const published=memberships(point)
 if(published.length){
  const best=published.slice().sort((a,b)=>(rank[b.kind]||0)-(rank[a.kind]||0))[0]
  return result(best.kind,'Published Class '+best.kind+' volume '+best.id,
   {t,lat,lon,alt,id:best.id,volumes:published,coverage:'published',source:'FAA class airspace polygons, 13 Nov 2026 replay'})
 }
 if(alt>=14500&&alt<18000)return result('E','Class E from 14,500 ft MSL to below 18,000 ft unless otherwise designated',
  {t,lat,lon,alt,floor:14500,ceiling:18000,reference:'MSL',coverage:'national-default',source:'AIM 3-2-6'})
 const agl=Number.isFinite(terrainFt)?alt-terrainFt:null
 return result('UNKNOWN','Below 14,500 ft and outside published B/C/D; Class E/G coverage is incomplete',
  {t,lat,lon,alt,agl,terrainFt,coverage:'missing',
   note:'Missing polygons are not treated as Class G. AGL floors need terrain.'})
}
function result(kind,reason,extra){
 return {class:classes.includes(kind)?kind:'UNKNOWN',reason,classF:'not applicable',...extra}
}
export function pairAirspace(a,b){
 const left=lookup(a),right=lookup(b)
 if(left.class==='UNKNOWN'||right.class==='UNKNOWN')
  return {a:left,b:right,controlling:'UNKNOWN',same:false,
   reason:'Airspace unknown for at least one aircraft; missing coverage is not treated as Class G'}
 if(left.class===right.class)
  return {a:left,b:right,controlling:left.class,same:true,reason:'Both aircraft in Class '+left.class}
 const known=[left,right].sort((x,y)=>(rank[y.class]||0)-(rank[x.class]||0))
 return {a:left,b:right,controlling:known[0].class,same:false,
  reason:'Pair evaluated across '+left.class+' / '+right.class+'; the less restrictive class is not selected from one aircraft alone'}
}
export function boundaryCase(point,deltaFt=0){
 return lookup([point[0],point[1],point[2],point[3]+deltaFt])
}
