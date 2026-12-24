import {volumes,towerHours,approachHours,localHours,directCenters,alternateCenters} from './atlanta-airspace.js'
import {distance,inside} from '../engine.js'
import {pos} from './sample.js'

export const current=(row,t)=>row?.from<=t&&t<row.until
export function configuration(config,t){
 const active=config?.windows?.filter(w=>current(w,t))||[]
 return active.length===1?active[0]:null
}
// Geography is a suggestion. Never infer a transfer from changing position.
export function geography(f,p,airports={},config){
 if(!p)return
 if(config?.windows){
  const w=configuration(config,p[0])
  if(!w)return
  const matches=w.volumes.filter(v=>Number.isFinite(p[3])&&v.bottomFt<=p[3]&&p[3]<v.topFt&&inside(p[2],p[1],v.ring))
  const positions=new Set(matches.map(v=>w.combined?.[v.position]||v.position))
  if(positions.size===1)return w.roles[[...positions][0]]
  if(positions.size||!w.synthetic)return
 }
 if(!usesAtlanta(airports,config))return baselineGeography(f,p,airports,config)
 return atlanta(f,p,airports,config)
}

// Only the dated regional replay opts in. Explicit scenarios and the compiled
// archive's original validation have their own configuration.
const atlantaTables=new WeakSet()
let packagedAirports=null
export function useAtlantaAirspace(airports){
 atlantaTables.add(airports)
 packagedAirports=airports
}
export function packagedAirportTable(){
 return packagedAirports
}
export function usesAtlanta(airports,config){
 return !config?.windows&&atlantaTables.has(airports)
}

// Preserve the provider selection used to compile the historical solver spans.
export function baselineGeography(f,p,airports,config){
 if(!p)return
 const near=[]
 for(const [k] of [f.origin||[],f.dest||[]]){
  const a=airports[k]
  if(!a)continue
  const d=distance(pos(p),pos([0,...a.p]))
  if(p[3]==null&&d<5)return [a.tower?(p[4]>30?'Tower':'Ground'):'Advisory',k]
  if(p[3]!=null&&p[3]<=16000){
   if(a.tower&&d<5&&p[3]<a.p[2]+2500)return ['Tower',k]
   if(d<45&&a.app)near.push([d,a.app])
  }
 }
 if(near.length)return ['TRACON',near.sort((a,b)=>a[0]-b[0])[0][1]]
 if(p[3]!=null&&config?.synthetic!==false)return ['ARTCC','ZTL '+(p[1]<(config?.lat??34)?'S':'N')+(p[2]<(config?.lon??-84)?'W':'E')]
}

// Hours are UTC seconds in this replay day. A range can wrap midnight.
export function inService(hours,t){
 if(!hours)return true
 const [start,end]=hours
 return start<=end?t>=start&&t<end:t>=start||t<end
}

// Index small cells once. Rings use [latitude, longitude] as in engine.inside.
const bins=new Map(),surface=new Set()
const cell=(y,x)=>y*10000+x
for(const v of volumes){
 const lat=v.ring.map(p=>p[0]),lon=v.ring.map(p=>p[1])
 if(v.floor==null)surface.add(v.id)
 for(let y=Math.floor(Math.min(...lat)*10);y<=Math.floor(Math.max(...lat)*10);y++){
  for(let x=Math.floor(Math.min(...lon)*10);x<=Math.floor(Math.max(...lon)*10);x++){
   const index=cell(y,x)
   if(!bins.has(index))bins.set(index,[])
   bins.get(index).push(v)
  }
 }
}
function within(v,y,x,z){
 return (v.floor==null||z>=v.floor)&&(v.inclusive?z<=v.top:z<v.top)&&inside(x,y,v.ring)
}
export function serviceWindow(site){
 if(!site)return
 const [kind,id]=site
 if(kind==='Tower'||kind==='Ground')return towerHours[id]
 if(kind==='TRACON')return approachHours[id]
}
function approach(id,a,t){
 return a.app&&inService(approachHours[a.app],t)&&inService(localHours[id],t)?a.app:null
}
// Published locations with direct center service or an alternate center
// use that provider if there is no active approach service at the site.
function enroute(id,a){
 return directCenters[id]||alternateCenters[a.app]
}
const range=(a,y,x)=>distance({lat:y,lon:x},{lat:a.p[0],lon:a.p[1]})
// For a partial track, use only approach providers associated with airspace
// the track actually samples. Never invent a departure or destination. This
// look-ahead is confined to retrospective playback, never the causal ledger.
const traversals=new WeakMap()
function crossed(f,t){
 const path=f.sim
 if(!path)return []
 let spans=traversals.get(path)
 if(!spans){
  spans=[]
  for(const p of path){
   const [time,y,x,z]=p
   if(!spans.length||p.breakBefore)spans.push({start:time,ids:new Set()})
   const span=spans.at(-1)
   span.end=time
   if(z==null||z>12500)continue
   const candidates=bins.get(cell(Math.floor(y*10),Math.floor(x*10)))
   for(const v of candidates||[]){
    if(!span.ids.has(v.id)&&within(v,y,x,z)&&inService(towerHours[v.id],time))span.ids.add(v.id)
   }
  }
  traversals.set(path,spans)
 }
 return spans.find(s=>s.start<=t&&t<=s.end)?.ids||[]
}

function atlanta(f,[t,y,x,z,speed],airports,config){
 if(![t,y,x].every(Number.isFinite)||t<0||t>=86400||z!==null&&!Number.isFinite(z))return
 let nearest=Infinity,site
 function consider(id,a,d){
  if(d>=45||d>nearest)return
  const app=approach(id,a,t)
  const center=!app&&enroute(id,a)
  if(!app&&!center)return
  const next=app?['TRACON',app]:['ARTCC',center]
  if(d<nearest){nearest=d;site=next}
  else if(site?.[1]!==next[1])site=null
 }
 if(z===null||z<=16000){
  // Surface tracks require a linked airport. Never infer taxi control from
  // a nearby unrelated field or from an airborne class boundary.
  for(const id of [f.origin?.[0],f.dest?.[0]]){
   const a=airports[id]
   if(!a)continue
   const d=range(a,y,x)
   if(z===null){
    if(d<5&&d<nearest){
     nearest=d
     const controlled=a.tower&&inService(towerHours[id],t)
     site=[controlled?(speed>30?'Tower':'Ground'):'Advisory',id]
    }
   }else{
    if(!surface.has(id)&&a.tower&&inService(towerHours[id],t)&&d<5&&z<a.p[2]+2500)return ['Tower',id]
    consider(id,a,d)
   }
  }
  if(z===null)return site

  // Published classes constrain a retrospective proxy, not delegated sectors.
  // An elevated shelf can suggest approach but never tower. Keep the low,
  // near-field gate for B/C cores, which extend well above the tower area.
  const candidates=bins.get(cell(Math.floor(y*10),Math.floor(x*10)))
  let tower,terminal
  for(const v of candidates||[]){
   const a=airports[v.id]
   if(!a||!within(v,y,x,z))continue
   if(v.floor==null&&a.tower&&inService(towerHours[v.id],t)&&
      (v.kind==='D'||z<a.p[2]+2500&&range(a,y,x)<5)){
    if(tower&&tower!==v.id)return
    tower=v.id
   }
   const provider=approach(v.id,a,t)
   if(provider&&v.kind!=='D')terminal=terminal&&terminal!==provider?'?':provider
  }
  if(tower)return ['Tower',tower]
  if(terminal==='?')return
  if(terminal)return ['TRACON',terminal]
  if(site!==undefined)return site??undefined
  // Reuse the existing 45 NM terminal proxy only where the endpoints
  // provide no service. Equal distances with different providers are ambiguous.
  for(const id of crossed(f,t)){
   const a=airports[id]
   if(a)consider(id,a,range(a,y,x))
  }
  if(site!==undefined)return site??undefined
 }
 if(config?.synthetic!==false)return ['ARTCC','ZTL '+(y<(config?.lat??34)?'S':'N')+(x<(config?.lon??-84)?'W':'E')]
}

// Published volume membership is geographic evidence only, never a clearance.
export function memberships([t,y,x,z]){
 if(!Number.isFinite(z))return []
 return (bins.get(cell(Math.floor(y*10),Math.floor(x*10)))||[])
  .filter(v=>within(v,y,x,z)&&inService(towerHours[v.id],t))
  .map(({id,kind})=>({id,kind}))
}
