import {useAtlantaAirspace} from './public/ztl/geography.js'
import {restoreStops} from './public/ztl/motion.js'
import {resolution} from './resolution.js'
import {expand} from './context.js'
import {readFileSync,writeFileSync,mkdirSync,existsSync,renameSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {isMainThread,parentPort,workerData} from 'node:worker_threads'
import {authorized,decide,model} from './controllers.js'
import {install,gate,payload,applyEntry} from './public/ztl/hybrid.js'
const root=new URL('./public/ztl/',import.meta.url)
const base=fileURLToPath(new URL('./data/ztl-20261113-luna-rag-v3/',import.meta.url))
const compiled=JSON.parse(readFileSync(new URL('hybrid.json',root)))
export const queue=compiled.cases
const file=i=>join(base,String(i)+'.json')
const index=join(base,'count')
export const count=()=>existsSync(index)?Number(readFileSync(index,'utf8')):0
export const saved=(start=0)=>Array.from({length:Math.max(0,count()-start)},(_,i)=>JSON.parse(readFileSync(file(i+start),'utf8')))
const packetFile=id=>join(base,'context-'+id+'.json.gz')
export function requestBody(id){
 if(!Number.isSafeInteger(id)||!queue[id]||!existsSync(packetFile(id)))return null
 return JSON.parse(gunzipSync(readFileSync(packetFile(id))))
}
function save(entry){
 mkdirSync(base,{recursive:true,mode:0o700})
 const i=count()
 if(entry.requestJSON){
  const path=packetFile(entry.audit.key)
  writeFileSync(path+'.tmp',gzipSync(entry.requestJSON),{mode:0o600})
  renameSync(path+'.tmp',path)
 }
 writeFileSync(file(i),JSON.stringify(entry),{mode:0o600})
 writeFileSync(index+'.tmp',String(i+1),{mode:0o600})
 renameSync(index+'.tmp',index)
}
export function loadWorld(){
 const read=name=>JSON.parse(gunzipSync(readFileSync(new URL(name+'.json',root))))
 const world=read('region')
 for(let i=0;i*500<world.flights.length;i++)read('paths'+i).forEach(([real,sim],j)=>Object.assign(world.flights[500*i+j],{real,sim}))
 restoreStops(world)
 useAtlantaAirspace(world.airports)
 for(const f of world.flights)delete f.real
 install(world,compiled)
 return world
}
export async function dispatch(e,world,key,send=fetch){
 const {pending,local}=gate([e],world)
 if(!pending.length)return local[0]||null
 const args=payload(pending,world)
 if(!authorized(args,queue))throw Error('Unrecognized encounter')
 const c=expand(args.cases[0],pending[0],world)
 const start=Date.now()
 let body
 const [result]=await decide(key,args,(url,options)=>{
  // Preserve just the exact JSON payload, never authentication or headers.
  body=options.body
  return send(url,options)
 })
 const latencyMs=Date.now()-start
 const entry=resolution(e,result,world)
 entry.audit.model=model
 entry.audit.usage=result.usage
 entry.audit.latencyMs=latencyMs
 entry.audit.citations=result.citationIds
 entry.audit.retrieved=c.passages.map(p=>p.id)
 entry.audit.participants=e.ids
 entry.audit.context={weather:c.details.weather,nearby:c.details.screenedTraffic,attempts:c.tried,
  revision:4,slots:Object.values(c.planning.runways.byStrip).reduce((n,slots)=>n+slots.length,0),
  contacts:c.planning.contacts.length,prior:c.planning.priorOutcomes.length}
 Object.defineProperty(entry,'requestJSON',{value:body})
 applyEntry(entry,world)
 return entry
}
if(!isMainThread&&workerData?.hybrid){
 let stop=false
 parentPort.on('message',()=>stop=true)
 const progress={done:0,escalated:0,applied:0}
 try{
  const world=loadWorld(),prior=saved(),completed=new Set()
  for(const entry of prior){
   entry.audit.participants=queue[entry.audit.key].ids
   applyEntry(entry,world);completed.add(entry.audit.key)
  }
  for(const id of workerData.ids){
   if(stop)break
   if(completed.has(id))continue
   const e=queue[id]
   parentPort.postMessage({...progress,current:id,site:e.site})
   const started=Date.now()
   const entry=await dispatch(e,world,workerData.key)
   if(entry){
    entry.audit.totalMs=Date.now()-started
    save(entry)
    if(entry.audit.model)progress.escalated++
    if(entry.audit.ok)progress.applied++
   }
   progress.done++
   await new Promise(resolve=>setImmediate(resolve))
  }
  parentPort.postMessage({...progress,finished:true,stopped:stop})
 }catch(error){
  const message=/^OpenAI HTTP \d{3}( \([a-z_]+\))?$/.test(error.message)?error.message:
   error.name==='TimeoutError'?'OpenAI timed out':error.message==='fetch failed'?'OpenAI connection failed':
   ['Incomplete result','Invalid indices','Invalid result'].includes(error.message)?error.message:'Simulation or storage error'
  parentPort.postMessage({...progress,finished:true,error:message})
 }finally{parentPort.close()}
}
