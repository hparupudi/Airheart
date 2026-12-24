// Airport METAR adapter. Missing reports stay missing. Airport weather cannot
// establish en-route VMC, cloud clearance away from the field, or a clearance.
let stations=null
export function useMetar(data){stations=data?.stations||data||null}
export function stationWeather(station,t){return reportAt(stations,station,t)}
export function flightWeather(flight,t){
 const station=flight?.origin?.[0]
 if(!station||station==='?')return null
 const report=stationWeather(station,t)
 return report.missing?null:report
}
const visSM=raw=>{
 const m=String(raw||'').match(/\b(M|P)?(\d+(?:\/\d+)?)SM\b/)
 if(!m)return null
 const n=m[2].includes('/')?m[2].split('/').reduce((a,b)=>a/b):+m[2]
 return m[1]==='M'?Math.max(0,n-0.01):n
}
const ceilingFt=raw=>{
 const layers=[...String(raw||'').matchAll(/\b(FEW|SCT|BKN|OVC|VV)(\d{3})\b/g)]
 const bases=layers.filter(x=>x[1]==='BKN'||x[1]==='OVC'||x[1]==='VV').map(x=>+x[2]*100)
 return bases.length?Math.min(...bases):null
}
export function parseMetar(text){
 if(!text||typeof text!=='string')return null
 return {text,visibilitySM:visSM(text),ceilingFt:ceilingFt(text),
  wind:/\b(\d{3}|VRB)\d{2}(G\d{2})?KT\b/.exec(text)?.[0]||null}
}
export function reportAt(table,station,t,{maxAge=5400}={}){
 const rows=table?.[station]
 if(!rows?.length||!Number.isFinite(t))return {station,missing:true,reason:'No packaged METAR for this station'}
 let best=null
 for(const [at,text] of rows){
  if(at<=t&&(!best||at>best.at))best={at,text}
 }
 if(!best)return {station,missing:true,reason:'No observation at or before this time'}
 const age=t-best.at
 if(age>maxAge)return {station,missing:true,reason:'Observation older than '+maxAge+' s',at:best.at,age}
 return {station,missing:false,at:best.at,age, ...parseMetar(best.text),source:'packaged METAR'}
}
export function vfrAirportEligible(report,airspaceClass){
 if(!report||report.missing)return {eligible:null,reason:'Weather observation missing'}
 if(report.visibilitySM==null)return {eligible:null,reason:'Visibility not parsed'}
 const need=airspaceClass==='G'?1:3
 if(report.visibilitySM<need)return {eligible:false,reason:'Reported visibility below '+need+' SM'}
 if(airspaceClass==='B')return {eligible:true,reason:'Reported visibility meets Class B VFR visibility; cloud clearance still local'}
 if(report.ceilingFt!=null&&report.ceilingFt<1000)return {eligible:false,reason:'Ceiling below 1,000 ft in surface controlled airspace'}
 return {eligible:true,reason:'Airport report meets basic VFR visibility/ceiling screen; en-route VMC remains unknown'}
}
