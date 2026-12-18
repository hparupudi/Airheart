import {gfs,reportWind,prepare,inside} from './engine.js'
export function createScenario(data,live){
  const {models,nav,winds,replay}=data
  const start=live?live.start:replay.start
  const windCells=new Map()
  function localWind(f,t){
    const i=Math.floor(f.lat),j=Math.floor(f.lon),cell=i*360+j
    if(!windCells.has(cell))windCells.set(cell,live.context.winds.filter(w=>
      Math.abs(w[0]-i-.5)<3.6&&(Math.abs(i)>72||Math.abs(w[1]-j-.5)<11)))
    return reportWind(windCells.get(cell),f,t)
  }
  const env={models,nav,zones:live?live.context.zones:[],windCells,wind:live?localWind:(f,t)=>gfs(winds,f,t)}
  for(const zone of env.zones)if(zone.rings){
    const lat=zone.rings[0].map(p=>p[1]),lon=zone.rings[0].map(p=>p[0])
    zone.bounds=[Math.min(...lat),Math.max(...lat),Math.min(...lon),Math.max(...lon)]
  }
  const flights=live?structuredClone(live.flights):structuredClone(replay.flights)
  flights.forEach(f=>prepare(f,env,start))
  return {env,start,flights}
}
export function isUS(lat,lon,map){
  return map.us.some(poly=>inside(lat,lon,poly[0])&&!poly.slice(1).some(r=>inside(lat,lon,r)))||
    (lat>17.5&&lat<18.6&&lon>-67.4&&lon<-64.5)||(lat>13.2&&lat<15.4&&lon>144.55&&lon<146)||
    (lat< -10&&lat> -15&&lon> -172&&lon< -168)
}
