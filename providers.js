import {gunzipSync} from 'node:zlib'
import {isUS} from './public/scenario.js'
import {point,course,distance} from './public/engine.js'

export const boxes=['24 -125 50 -66','50 -180 72 -129','18 -161 23 -154','17 -68 19 -64','50 170 55 180','13 144 21 146','-15 -172 -10 -168']
const code=a=>a?.code_icao||a?.code||''
const finite=(lat,lon)=>Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180
export function normalize(f,nav){
  const p=f.last_position,origin=code(f.origin),dest=code(f.destination),path=[]
  const add=(name,lat,lon,alt=null)=>{
    if(!finite(lat,lon))return
    if(path.length&&distance(point(path.at(-1)),{lat,lon})<.15){
      if(name===dest)path.pop();else return
    }
    path.push([name,lat,lon,alt,0,''])
  }
  const airport=id=>nav.airports[id]||nav.airports['K'+id]
  const from=airport(origin),to=airport(dest)
  if(from)add(origin,...from.slice(0,3))
  let decoded=0
  for(const fix of f.fixes||[]){
    if(finite(fix.latitude,fix.longitude)){add(fix.name,fix.latitude,fix.longitude);decoded++}
  }
  const raw=f.waypoints||[]
  if(!decoded)for(let i=0;i<raw.length-1;i+=2)add('WP'+(1+i/2),raw[i],raw[i+1])
  const hasPoints=decoded||raw.length>=2
  if(!hasPoints&&f.route){
    for(const token of f.route.split(/\s+/)){
      const candidates=nav.fixes[token.split('/')[0]]
      if(candidates?.length===1)add(token,...candidates[0])
    }
  }
  if(to)add(dest,...to.slice(0,3))
  const here={lat:p.latitude,lon:p.longitude},alt=p.altitude*100
  // Join the nearest finite route segment, retaining past fixes for the display.
  let k=0,best=Infinity
  for(let i=1;i<path.length;i++){
    const a=point(path[i-1]),b=point(path[i]),ab=distance(a,b),ax=distance(a,here),bx=distance(here,b)
    const frac=Math.min(1,Math.max(0,(ab*ab+ax*ax-bx*bx)/(2*ab*ab||1)))
    const diff=Math.sqrt(Math.max(0,ax*ax+(frac*ab)**2-2*frac*ab*ax*Math.cos((course(a,b)-course(a,here))*Math.PI/180)))
    if(diff<best){best=diff;k=i}
  }
  if(path.length===1&&from&&!to&&path[0][0]===origin)path.length=0
  if(!from&&path.length>1&&distance(here,point(path[0]))<best+.1)k=0
  const level=f.filed_altitude?f.filed_altitude*100:alt
  let left=0
  for(let i=path.length-1;i>=0;i--){
    const w=path[i]
    if(i<path.length-1)left+=distance(point(w),point(path[i+1]))
    if(w[3]==null)w[3]=to?Math.min(level,to[2]+left*310):level
    if(w[3]>15000)w[4]=f.filed_airspeed||0
    else if(to&&left<35)w[4]=Math.min(p.groundspeed,200)
  }
  return {id:f.fa_flight_id,call:f.ident||f.ident_icao||'Unknown',type:f.aircraft_type||'Unknown',
    origin,dest,...here,alt,heading:p.heading,gs:p.groundspeed,path,k,incomplete:!to,
    target:Date.parse(f.scheduled_on)/1000||null,observed:p.timestamp,route:f.route||'',
    filedAltitude:f.filed_altitude?level:null,filedSpeed:f.filed_airspeed||null,
    source:decoded?'Filed fixes':hasPoints?'AeroAPI waypoints':path.length>2?'Partial route':to?'Direct estimate':'Position only'}
}

export async function importTraffic({limit,nav,map,request,progress=()=>{},cancel=()=>false}){
  if(!Number.isInteger(limit)||limit<1||limit>15000)throw Error('Choose a page limit between 1 and 15,000.')
  const records=new Map(),queue=boxes.map(query=>({query})),seen=new Set()
  const summary={used:0,search:0,details:0,routes:0,excluded:0,stop:'Search exhausted'}
  async function get(url,kind){
    if(cancel())throw Error('Stopped')
    summary.used++;summary[kind]++;progress({...summary,count:records.size})
    return request(url)
  }
  try{
    const searchBudget=Math.max(1,Math.floor(limit*.65))
    let detail=0,fix=0
    while(summary.used<limit){
      const items=Array.from(records.values())
      if(queue.length&&(summary.search<searchBudget||detail>=items.length&&fix>=items.length)){
        const {query,cursor}=queue.shift()
        const params=new URLSearchParams({query:'-latlong "'+query+'"',max_pages:'1'})
        if(cursor)params.set('cursor',cursor)
        const data=await get('/flights/search?'+params,'search')
        for(const row of data.flights||[]){
          const p=row.last_position
          if(!row.fa_flight_id||!p||!finite(p.latitude,p.longitude)||!Number.isFinite(p.altitude)||
            !Number.isFinite(p.groundspeed)||row.actual_on||!isUS(p.latitude,p.longitude,map)){summary.excluded++;continue}
          if(!records.has(row.fa_flight_id))records.set(row.fa_flight_id,row)
        }
        if(data.links?.next){
          const cursor=new URL(data.links.next,'https://aeroapi.flightaware.com').searchParams.get('cursor')
          if(cursor&&!seen.has(query+cursor)){queue.push({query,cursor});seen.add(query+cursor)}
        }
      }else if(detail<items.length&&(detail<=fix||items[fix]?.waypoints?.length)){
        const f=items[detail++],id=f.fa_flight_id
        const data=await get('/flights/'+encodeURIComponent(id)+'?ident_type=fa_flight_id&max_pages=1','details')
        const info=data.flights?.find(x=>x.fa_flight_id===id)
        if(info)for(const key of ['route','filed_altitude','filed_airspeed','scheduled_on','aircraft_type','origin','destination'])
          if(info[key]!=null)f[key]=info[key]
      }else if(fix<items.length){
        const f=items[fix++]
        const data=await get('/flights/'+encodeURIComponent(f.fa_flight_id)+'/route','routes')
        f.fixes=data.fixes
      }else break
    }
    if(summary.used===limit)summary.stop='Page limit reached'
  }catch(err){summary.stop=err.message}
  const flights=Array.from(records.values(),f=>normalize(f,nav))
  return {summary,flights,start:Date.now()/1000}
}
export const tfrURL='https://tfr.faa.gov/geoserver/TFR/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=TFR%3AV_TFR_LOC&outputFormat=application%2Fjson'
export const wxURL='https://aviationweather.gov/data/cache/aircraftreports.cache.csv.gz'
export function parseWeather(bytes){
  const csv=bytes[0]===31?gunzipSync(bytes).toString():bytes.toString()
  const [header,...rows]=csv.trim().split(/\r?\n/)
  const idx=['latitude','longitude','altitude_ft_msl','wind_dir_degrees','wind_speed_kt','observation_time'].map(k=>header.split(',').indexOf(k))
  if(idx.includes(-1))throw Error('Weather schema changed')
  return rows.flatMap(line=>{
    const cols=line.split(',')
    if(idx.some(i=>!cols[i]))return []
    const w=idx.map((v,i)=>i===5?Date.parse(cols[v])/1000:Number(cols[v]))
    return w.every(Number.isFinite)&&w[3]<=360&&w[4]>=0&&w[4]<250?[w]:[]
  })
}
export function parseZones(features){
  return features.flatMap(({geometry:g,properties:p})=>{
    if(!g||!['Polygon','MultiPolygon'].includes(g.type))return []
    return (g.type==='Polygon'?[g.coordinates]:g.coordinates).map(rings=>({
      rings,name:p.NOTAM_KEY+' · '+p.TITLE,floor:-2000,top:100000,advisory:true
    }))
  })
}
export async function context(){
  const load=async url=>{
    const response=await fetch(url,{headers:{'user-agent':'FlightLab-Airspace/1.0 (local research)'},signal:AbortSignal.timeout(15000)})
    if(!response.ok)throw Error(String(response.status))
    return Buffer.from(await response.arrayBuffer())
  }
  const [weather,closures]=await Promise.allSettled([load(wxURL).then(parseWeather),load(tfrURL).then(b=>parseZones(JSON.parse(b).features))])
  return {winds:weather.value||[],zones:closures.value||[],at:new Date().toISOString(),
    errors:[...(!weather.value?['NOAA unavailable']:[]),...(!closures.value?['FAA TFR unavailable']:[])]}
}
