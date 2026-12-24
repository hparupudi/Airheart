import {guardPlan} from './guard.js'
import {persist} from './flight-rules.js'
import {evaluate} from './evaluate.js'
import {flightWeather} from './weather.js'
import {distance as range} from '../engine.js'
import {authority as policy} from './authority.js'
// Independent trajectory screen. No use of model confidence or reasoning.
import {inside,distance} from '../engine.js'
import {sample,pos} from './sample.js'
import {loss,active,owner} from './traffic.js'
const fail=reason=>({ok:false,reason})
export function checkPlan(plan,e,world){
 if(!plan.ok)return plan
 const denied=policy(plan,world)
 if(denied)return fail(denied)
 const {flights,ring,airports,log}=world
 const {path,id,at,end,delay}=plan,f=flights[id]
 if(!e.ids.includes(id)||!f)return fail('Unassigned aircraft')
 if(delay){
  const unsafe=guardPlan(world,f,path,at,path.at(-1)[0],e.ids)
  if(unsafe)return fail(unsafe)
  // Release spacing and the shifted path were checked by verify.js.
  if(f.windows?.length)return fail('Conflict with a later maneuver')
  const other=flights[e.ids.find(i=>i!==id)]
  if(e.type==='runway'){
   const gap=e.gap+(id===e.ids[0]?-delay:delay)
   if(Math.abs(gap)<65)return fail('Runway pair remains in conflict')
  }else for(let t=e.t;t<=e.end;t++)if(loss(sample(path,t),sample(other.sim,t)))return fail('Surface conflict remains')
  return plan
 }
 if(plan.taxi){
  const traffic=flights.filter(g=>g.hex!==f.hex&&g.sim[0][0]<=end&&g.sim.at(-1)[0]>=at)
  for(let u=at;u<=end;u++){
   const p=sample(path,u)
   if(!p||p[3]!=null||!Number.isFinite(p[4])||p[4]>28||!inside(p[2],p[1],ring))return fail('Taxi speed or position')
   for(const g of traffic){
    const q=sample(g.sim,u)
    if(q&&q[3]==null&&distance(pos(p),pos(q))<.025)return fail('Surface spacing')
   }
  }
  return plan
 }
 if(at>=e.t||end<=e.end)return fail('Conflict outside action')
 for(const t of [at,end]){
  const a=sample(f.sim,t),b=sample(path,t)
  if(!a||!b||a[3]!==b[3]||distance(pos(a),pos(b))>.00001)return fail('Discontinuous rejoin')
 }
 let prev=null
 for(const p of path){
  if(p[0]<at||p[0]>end)continue
  if(!p.every(Number.isFinite)||p[3]<5000||p[3]>45000||p[4]<50||p[4]>650||!inside(p[2],p[1],ring))return fail('Outside simulation bounds')
  if(prev){
   const dt=p[0]-prev[0]
   if(dt<=0||Math.abs(p[3]-prev[3])>48*dt+.01)return fail('Vertical rate limit')
   if(plan.horizontal&&Math.abs(p[4]-prev[4])>3*dt+2)return fail('Acceleration limit')
   const bankRate=9.81*Math.tan(25*Math.PI/180)/(p[4]*.51444)*180/Math.PI
   if(plan.horizontal&&Math.abs((p[5]-prev[5]+540)%360-180)>bankRate*dt+2)return fail('Turn rate limit')
  }
  prev=p
 }
 const deniedPath=guardPlan(world,f,path,at,end,e.ids)
 if(deniedPath)return fail(deniedPath)
 const others=flights.filter(g=>g.hex!==f.hex&&g.sim[0][0]<=end&&g.sim.at(-1)[0]>=at)
 for(let u=at;;u=Math.min(u+5,end)){
  const p=sample(path,u)
  for(const g of others){
   const q=sample(g.sim,u)
   if(q&&Math.abs(p[1]-q[1])<.09&&loss(p,q))return fail(e.ids.includes(g.id)?'Pair still conflicts':'Secondary conflict')
  }
  if(u===end)break
 }
 const g=flights[e.ids.find(i=>i!==id)]
 const ruleF=persist(f,path,{weather:flightWeather(f,path?.[0]?.[0])}),ruleG=persist(g,g.sim,{weather:flightWeather(g,g.sim?.[0]?.[0])})
 for(let u=e.t;u<=e.end;u+=5){
  const p=sample(path,u),q=sample(g.sim,u)
  if(loss(p,q))return fail('Pair still conflicts')
  if(p&&q&&p[3]!=null&&q[3]!=null){
   const modeled=evaluate({mode:'inferred',t:u,nm:range(pos(p),pos(q)),ft:Math.abs(p[3]-q[3]),
    a:{id:f.id,call:f.call,type:f.type,lat:p[1],lon:p[2],baro:p[3],speed:p[4],track:p[5],quality:{valid:true}},
    b:{id:g.id,call:g.call,type:g.type,lat:q[1],lon:q[2],baro:q[3],speed:q[4],track:q[5],quality:{valid:true}},
    ruleA:ruleF,ruleB:ruleG})
   if(modeled.classification==='MODELED_SHORTFALL')return fail('Modeled separation shortfall remains')
  }
 }
 return plan
}
