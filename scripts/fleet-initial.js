// Rebuild the independent Atlanta Center day. No provider calls.
import fs from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {enrich} from '../public/ztl/benchmark.js'
import {coverage} from '../public/ztl/coverage.js'
import {stationaryPath} from '../public/ztl/motion.js'
import {demand,network,route,guide,trajectory} from './fleet-route.js'

export function buildRoutes(graphFile,visitsFile){
if(!visitsFile)throw Error('Provide the Oct 29 nasr-graph-2 .json.gz and visits.json')
const file=name=>new URL('../public/ztl/'+name+'.json',import.meta.url)
const parse=path=>JSON.parse(fs.readFileSync(path))
const unzip=path=>JSON.parse(gunzipSync(fs.readFileSync(path)))
const world=unzip(file('region')),{flights,airports,ring}=world
const evidence=parse(file('coverage'))
evidence.military=new Set(evidence.military)
const nav=parse(new URL('../public/data/nasr.json',import.meta.url))
const {frames}=parse(visitsFile)
function makeNetwork(){
 const graph=unzip(graphFile)
 if(graph.version!=='nasr-graph-2'||graph.provenance.cycle!=='2026-10-29'||frames[0][0]!==1794528000||frames.at(-1)[0]<1794614400)throw Error('Input cycle mismatch')
 return network(graph,ring)
}
const net=makeNetwork()
console.log('FAA nodes',net.nodes.length)
for(let i=0;i*500<flights.length;i++){
 const paths=unzip(file('paths'+i)),block=flights.slice(i*500,i*500+paths.length)
 block.forEach((f,j)=>{f.real=paths[j][0];f.stationary=!!stationaryPath(f.real)})
 enrich(block,unzip(file('reports'+i)),i*500).forEach(({real},j)=>{block[j].real=real;block[j].sim=real})
}
const latest=new Map()
for(const f of [...flights].sort((a,b)=>b.times[0]-a.times[0])){
 f.until=latest.get(f.hex)??86400
 latest.set(f.hex,f.times[0])
}
function attempt(f,options){
 const d=f.demand,side=options.side||0
 if(!f.guides.has(side))f.guides.set(side,guide(route(d,net,side),d,ring))
 const p=trajectory(d,f.guides.get(side),frames,options)
 if(p&&p.path.at(-1)[0]<=f.until)return p
}
for(const f of flights){
 const c=coverage(f,world,evidence)
 f.scope=c
 f.demand=demand(f,c,airports,nav)
 if(!f.demand){f.reason=c.complete?'Special operation or short leg':'Insufficient regional coverage';continue}
 f.guides=new Map()
 f.plan=attempt(f,{})||attempt(f,{side:1})||attempt(f,{side:-1})
 if(!f.plan){f.reason='No feasible route in bounds';delete f.demand;continue}
 f.sim=f.plan.path;f.initial=f.plan
}
const planned=flights.filter(f=>f.plan)
console.log('planned',planned.length,'airways',planned.filter(f=>f.plan.route.some(r=>r[4]!=='DCT')).length)
function* alternatives(f,pass,hits){
 const steps=pass===0?[1000,-1000,2000,-2000]:[3000,-3000,4000,-4000]
 const {side,level,speed,delay}=f.plan
 const current={side,level,speed,delay}
 if(pass===4){
  // Only the highest tier remains in this search. Check the immediate
  // neighborhood of each slot and speed against all current reservations.
  if(f.demand.dep)for(let wait=0;wait<=300;wait+=5){
   for(const turn of [side,...[-1,1,0].filter(n=>n!==side)])
    yield attempt(f,{...current,side:turn,delay:wait})
  }
  for(const turn of [-1,0,1])for(let n=90;n<=110;n++)
   for(const step of new Set([level,-3000,0,3000]))
    yield attempt(f,{...current,side:turn,speed:n/100,level:step})
  return
 }
 if(pass===3){
  // Search smaller timing changes around the remaining closest encounters.
  const severe=hits.some(e=>e.rank===2)
  for(const offset of [15,-15,45,-45,75,-75,105,-105,150,210,270,300]){
   const wait=delay+offset
   if(f.demand.dep&&wait>=0&&wait<=300)yield attempt(f,{...current,delay:wait})
  }
  for(const turn of [side,...[-1,1,0].filter(n=>n!==side)]){
   for(const factor of [.98,1.02,.94,1.06,.9,1.1]){
    yield attempt(f,{...current,side:turn,speed:factor})
    if(severe)for(const step of [-2000,2000])yield attempt(f,{...current,side:turn,speed:factor,level:step})
   }
  }
  return
 }
 for(const offset of steps)yield attempt(f,{...current,level:offset})
 for(const factor of [.96,1.04,.91,1.08])yield attempt(f,{...current,speed:factor})
 for(const alt of [-1,1,0])if(alt!==side)yield attempt(f,{...current,side:alt})
 if(f.demand.dep)for(const wait of [30,60,90,120,180,240])yield attempt(f,{...current,delay:wait})
 if(pass>0)for(const turn of [-1,1])for(const offset of [-2000,2000])yield attempt(f,{...current,side:turn,level:offset})
}
return {world,planned,alternatives}
}
