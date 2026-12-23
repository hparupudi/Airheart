// Text rendering only. Never use a rendered line as a command or clearance record.
import {sample} from './sample.js'
const operators={ATN:'Air Transport',DAL:'Delta',AAL:'American',UAL:'United',SWA:'Southwest',
 FDX:'FedEx',UPS:'UPS',SKW:'SkyWest',JBU:'JetBlue',NKS:'Spirit Wings',ASA:'Alaska',
 RPA:'Brickyard',FFT:'Frontier Flight',ENY:'Envoy',JIA:'Blue Streak',PDT:'Piedmont',
 EDV:'Endeavor',EJA:'Execjet',BAW:'Speedbird',DLH:'Lufthansa',ACA:'Air Canada'}
const alphabet='Alfa Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey X-ray Yankee Zulu'.split(' ')
const spell=s=>[...s].map(c=>alphabet[c.charCodeAt(0)-65]||c).join(' ')
export function callsign(f){
 const code=String(f.call||f.hex||'Flight '+f.id).trim().toUpperCase()
 const m=code.match(/^([A-Z]{3})(\d{1,4})([A-Z]?)$/)
 if(m&&operators[m[1]])return operators[m[1]]+' '+m[2]+(m[3]?' '+spell(m[3]):'')
 return /^N\d/.test(code)?spell(code):code
}
const places={A80:'Atlanta',KATL:'Atlanta',KPDK:'Peachtree',KCLT:'Charlotte',KCHA:'Chattanooga',KBHM:'Birmingham',KHSV:'Huntsville',KTYS:'Knoxville',KBNA:'Nashville'}
export function station([kind,id],f,from){
 if(kind==='ARTCC')return id.startsWith('ZTL')?'Atlanta Center':id+' Center'
 const role=kind==='TRACON'?(from?.[0]==='Tower'?'Departure':'Approach'):kind
 return (places[id]||id)+' '+role
}
// Fictional replay-only assignments. These are not a current facility directory.
export function frequency([kind,id]){
 const sectors={'ZTL SW':'127.35','ZTL NW':'125.35','ZTL NE':'133.45','ZTL SE':'128.75'}
 if(kind==='ARTCC'&&sectors[id])return sectors[id]
 const n=[...String(id)].reduce((a,c)=>(a*31+c.charCodeAt(0))%80,0)
 return (({Tower:118,Ground:121,TRACON:123,ARTCC:130}[kind]||126)+n%20*.05).toFixed(2)
}
export const altitude=z=>z>=18000?'flight level '+Math.round(z/100):Math.round(z/100)*100+' feet'
export function report(path,t){
 const z=sample(path,t)?.[3]
 if(z==null)return ''
 const earlier=sample(path,Math.max(path[0][0],t-10))?.[3]
 const trend=earlier==null?'at':z-earlier>50?'climbing through':earlier-z>50?'descending through':'at'
 return ', '+trend+' '+altitude(z)
}
const runway=s=>'runway '+s.replace(/^0/,'').replace(/([LRC])$/,(_,c)=>({L:' left',R:' right',C:' center'})[c])
const via=s=>s?' via '+s.split(/\s*→\s*/).map(spell).join(', '):''
const cap=s=>s[0].toUpperCase()+s.slice(1)
function clearance(row,f){
 const [t,,,,text]=row
 const a=row.maneuver
 const p=sample(f.sim,Math.min(f.sim.at(-1)[0],Math.max(t,f.sim[0][0])))
 let m
 if((m=text.match(/^Cleared (for takeoff|to land) runway (\d\d?[LRC]?)\./i)))
  return runway(m[2])+', cleared '+m[1]
 if((m=text.match(/^Taxi to runway (\d\d?[LRC]?)(?: via (.+?))?\. Hold short\./i))){
  if(!m[2])return null
  return runway(m[1])+', taxi'+via(m[2])+', hold short of '+runway(m[1])
 }
 if((m=text.match(/^Exit runway\. Taxi to parking(?: via (.+?))?\./)))
  return 'taxi to parking'+via(m[1])
 if(/^Hold position/.test(text)||['stop','release'].includes(a?.effect))return 'hold position'
 if(/^Adjust taxi pace/.test(text))return text.includes('later')?'reduce taxi speed':'expedite taxi'
 if(a?.effect==='taxi')return a.delaySec>0?'reduce taxi speed':'expedite taxi'
 if(a?.effect==='taxiRoute'&&a.via?.length)return 'taxi'+via(a.via.join(' → '))
 if(a?.effect==='direct'&&a.via?.length)return 'proceed direct '+a.via.join(', then direct ')
 if(a?.effect==='route'&&a.via?.length)return 'cleared via '+a.via.join(', ')
 if(a?.effect==='goAround')return 'go around'
 if(a?.effect==='runway'&&a.via?.length)return 'change to '+runway(a.via[0])
 if(a?.effect==='hold')return null // A circuit alone lacks the required holding details.
 if(a?.effect==='pace')return null // A time delta supplies no assigned airspeed.
 const words=[]
 const change=text.match(/^(Climb|Descend) ([\d,]+) ft/)
 const offset=a?.altitudeFt||(change?(change[1]==='Climb'?1:-1)*Number(change[2].replaceAll(',','')):0)
 if(offset&&p?.[3]!=null)words.push((offset>0?'climb':'descend')+' and maintain '+altitude(p[3]+offset))
 if(text==='Resume route altitude.'){
  const z=sample(f.sim,t+60)?.[3]
  if(z!=null&&p?.[3]!=null&&Math.abs(z-p[3])>=100)
   words.push((z>p[3]?'climb':'descend')+' and maintain '+altitude(z))
 }
 const turn=text.match(/vector (\d+)° (right|left)/)
 const degrees=a?.turnDeg||(turn?Number(turn[1])*(turn[2]==='left'?-1:1):0)
 if(degrees)words.push('turn '+Math.abs(degrees)+' degrees '+(degrees>0?'right':'left'))
 const speed=a?.speedKt||Number(text.match(/speed adjustment (-?\d+) kt/)?.[1]||0)
 if(speed)words.push((speed>0?'increase':'reduce')+' speed '+Math.abs(speed)+' knots')
 return words.join(', ')||null
}
export function operations(row,f){
 const [at,id,kind,site,msg]=row
 if(row.caseId!=null||row.audit)return [row]
 const call=callsign(f)
 const advisory=kind==='Advisory'
 const words=advisory?null:clearance(row,f)
 if(!words){
  const note=row.slice()
  if(!advisory){
   note[4]=call+' · '+(/^Cleared /.test(msg)?'Runway unavailable for '+(/land/.test(msg)?'landing':'takeoff'):/^Taxi to/.test(msg)?'Incomplete taxi route':'Incomplete instruction')+' · '+msg
  }
  return [Object.assign(note,{original:msg,source:advisory?'Advisory · No ATC clearance':'Simulation note · '+(row.source||'Flight operations')})]
 }
 const source=(row.source||kind)+(/^(Climb|Descend|Resume route altitude)|altitude Δ/.test(msg)?' · Inferred level':'')
 const pair=[]
 function say(time,speaker,body){
  const line=[time,id,kind,site,body]
  Object.assign(line,{speaker,phase:speaker==='Pilot'?'reply':'instruction',source:'Simulated radio · '+speaker+' · '+source,original:msg})
  pair.push(line)
 }
 say(at,'ATC',call+', '+words+'.')
 if(at+3<86400&&at+3<=f.sim.at(-1)[0])say(at+3,'Pilot',cap(words)+', '+call+'.')
 const span=Number(msg.match(/Rejoin profile in (\d+) s/)?.[1]||row.maneuver?.durationSec||0)
 if(span&&row.end!=null&&(!row.maneuver||row.maneuver.effect==='profile')){
  const returnAt=row.recoveryAt??row.end-Math.min(90,span/3,row.ramp??90)
  const z=sample(f.sim,row.end)?.[3],prior=sample(f.sim,returnAt)?.[3]
  const revert=[]
  if(z!=null&&prior!=null&&Math.abs(z-prior)>=100&&/^(Climb|Descend)|altitude Δ/.test(msg))
   revert.push((z>prior?'climb':'descend')+' and maintain '+altitude(z))
  if(/vector |turn /.test(msg))revert.push('resume own navigation')
  if(/speed adjustment |speed Δ/.test(msg))revert.push('resume normal speed')
  if(returnAt>at+3&&returnAt<86400&&returnAt<=f.sim.at(-1)[0]&&revert.length){
   say(returnAt,'ATC',call+', '+revert.join(', ')+'.')
   if(returnAt+3<=f.sim.at(-1)[0]&&returnAt+3<86400)say(returnAt+3,'Pilot',cap(revert.join(', '))+', '+call+'.')
  }
 }
 return pair
}
