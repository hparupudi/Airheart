// Three-dimensional, time-aware airspace lookup. Published B/C/D and national
// A/E defaults stay first. Below 14,500 ft outside those volumes, inferred
// lookup assigns a modeled Class E or G from AIM default floors. Missing
// position or altitude stays UNKNOWN. Class F is not used in the United States.
import {memberships,packagedAirportTable} from './geography.js'
import {retrieve,airspaceQuery} from './rule-rag.js'
export const classes=['A','B','C','D','E','G','UNKNOWN']
const rank={B:5,C:4,D:3,E:2,G:1,A:6,UNKNOWN:0}
const nm=(lat1,lon1,lat2,lon2)=>Math.hypot((lat1-lat2)*60,(lon1-lon2)*49.5)
let airportBins=null,airportSource=null
function cell(y,x){return y+':'+x}
function airportIndex(){
 const table=packagedAirportTable()
 if(!table)return null
 if(airportSource===table&&airportBins)return airportBins
 airportBins=new Map();airportSource=table
 for(const [id,airport] of Object.entries(table)){
  const p=airport?.p
  if(!p||!Number.isFinite(p[0])||!Number.isFinite(p[1]))continue
  const key=cell(Math.floor(p[0]*10),Math.floor(p[1]*10))
  if(!airportBins.has(key))airportBins.set(key,[])
  airportBins.get(key).push({id,lat:p[0],lon:p[1],elev:Number.isFinite(p[2])?p[2]:null,
   approach:!!airport.app,tower:!!airport.tower})
 }
 return airportBins
}
function nearestAirport(lat,lon){
 const bins=airportIndex()
 if(!bins)return null
 let best=null
 const y0=Math.floor(lat*10),x0=Math.floor(lon*10)
 for(let dy=-6;dy<=6;dy++)for(let dx=-6;dx<=6;dx++){
  for(const airport of bins.get(cell(y0+dy,x0+dx))||[]){
   const d=nm(lat,lon,airport.lat,airport.lon)
   if(!best||d<best.nm)best={...airport,nm:d}
  }
 }
 return best
}
function modeledFloor(point){
 const [,lat,lon,alt]=point
 const near=nearestAirport(lat,lon)
 const terrainFt=near&&near.nm<=40&&near.elev!=null?near.elev:null
 const floorAgl=near&&near.nm<=10&&(near.approach||near.tower)?700:1200
 if(terrainFt!=null){
  const agl=alt-terrainFt
  return {kind:agl<floorAgl?'G':'E',agl,terrainFt,floorAgl,near,
   reason:(agl<floorAgl?'Modeled Class G below ':'Modeled Class E at or above ')+floorAgl+' ft AGL',
   note:'Published Class E/G polygons and a terrain grid are unavailable. Nearest packaged airport elevation is a local AGL proxy.'}
 }
 return {kind:alt<1200?'G':'E',agl:null,terrainFt:null,floorAgl:1200,near:null,
  reason:alt<1200?'Modeled Class G below 1,200 ft MSL without a terrain proxy':'Modeled Class E at or above 1,200 ft MSL without a terrain proxy',
  note:'Published Class E/G polygons and terrain are unavailable. This MSL fallback is a modeled default, not chart coverage.'}
}
export function lookup(point,{terrainFt=null}={}){
 if(!point||!Number.isFinite(point[1])||!Number.isFinite(point[2]))
  return result('UNKNOWN','Position missing',{coverage:'missing'})
 const [t,lat,lon,alt]=point
 if(!Number.isFinite(alt))return result('UNKNOWN','Altitude missing',{coverage:'missing',t,lat,lon})
 if(alt>=18000&&alt<=60000)return result('A','Class A from 18,000 ft MSL through FL600',
  {t,lat,lon,alt,floor:18000,ceiling:60000,reference:'MSL',coverage:'national-default',source:'AIM 3-2-2 / 14 CFR 71.33',
   retrieved:retrieve(airspaceQuery(point,{kind:'A'}),{topic:'airspace'})})
 if(alt>60000)return result('E','Airspace above FL600 is Class E',
  {t,lat,lon,alt,floor:60000,reference:'MSL',coverage:'national-default',source:'AIM 3-2-6',
   retrieved:retrieve(airspaceQuery(point,{kind:'E'}),{topic:'airspace'})})
 const published=memberships(point)
 if(published.length){
  const best=published.slice().sort((a,b)=>(rank[b.kind]||0)-(rank[a.kind]||0))[0]
  return result(best.kind,'Published Class '+best.kind+' volume '+best.id,
   {t,lat,lon,alt,id:best.id,volumes:published,coverage:'published',source:'FAA class airspace polygons, 13 Nov 2026 replay',
    retrieved:retrieve(airspaceQuery(point,{published:best.kind}),{topic:'airspace'})})
 }
 if(alt>=14500&&alt<18000)return result('E','Class E from 14,500 ft MSL to below 18,000 ft unless otherwise designated',
  {t,lat,lon,alt,floor:14500,ceiling:18000,reference:'MSL',coverage:'national-default',source:'AIM 3-2-6',
   retrieved:retrieve(airspaceQuery(point,{kind:'E'}),{topic:'airspace'})})
 if(Number.isFinite(terrainFt)){
  const agl=alt-terrainFt,floorAgl=1200
  const kind=agl<floorAgl?'G':'E'
  return result(kind,(kind==='G'?'Modeled Class G below ':'Modeled Class E at or above ')+floorAgl+' ft AGL',
   {t,lat,lon,alt,agl,terrainFt,floor:terrainFt+floorAgl,reference:'AGL',coverage:'modeled',
    source:'AIM 3-2-6 / 3-2-7',retrieved:retrieve(airspaceQuery(point,{agl,floorAgl,kind}),{topic:'airspace'}),
    note:'Caller-supplied terrain. Published Class E/G polygons are unavailable.'})
 }
 const modeled=modeledFloor(point)
 return result(modeled.kind,modeled.reason,
  {t,lat,lon,alt,agl:modeled.agl,terrainFt:modeled.terrainFt,floorAgl:modeled.floorAgl,
   airport:modeled.near?.id||null,airportNm:modeled.near?Number(modeled.near.nm.toFixed(2)):null,
   reference:modeled.terrainFt!=null?'AGL':'MSL',coverage:'modeled',source:'AIM 3-2-6 / 3-2-7',
   retrieved:retrieve(airspaceQuery(point,{agl:modeled.agl,floorAgl:modeled.floorAgl,kind:modeled.kind}),{topic:'airspace'}),
   note:modeled.note})
}
function result(kind,reason,extra){
 return {class:classes.includes(kind)?kind:'UNKNOWN',reason,classF:'not applicable',...extra}
}
export function pairAirspace(a,b){
 const left=lookup(a),right=lookup(b)
 if(left.class==='UNKNOWN'||right.class==='UNKNOWN')
  return {a:left,b:right,controlling:'UNKNOWN',same:false,
   reason:'Airspace unknown because position or altitude is missing'}
 if(left.class===right.class)
  return {a:left,b:right,controlling:left.class,same:true,reason:'Both aircraft in Class '+left.class}
 const known=[left,right].sort((x,y)=>(rank[y.class]||0)-(rank[x.class]||0))
 return {a:left,b:right,controlling:known[0].class,same:false,
  reason:'Pair evaluated across '+left.class+' / '+right.class+'; the less restrictive class is not selected from one aircraft alone'}
}
export function boundaryCase(point,deltaFt=0){
 return lookup([point[0],point[1],point[2],point[3]+deltaFt])
}
