import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {fleetProposal} from './fleet-provider.js'
import {source} from './retrieval.js'
import {centerSearch} from './artcc-retrieval.js'
import {model} from './controllers.js'
import {Worker} from 'node:worker_threads'
import {queue,saved,count,requestBody} from './dispatch.js'
let worker,runState={finished:true}

import http from 'node:http'
import fs from 'node:fs'
import {parseEnv} from 'node:util'
import {setTimeout as sleep} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import {analyze} from './agents.js'
import {importTraffic,context} from './providers.js'

const root=fileURLToPath(new URL('./public/',import.meta.url))
const port=Number(process.env.PORT||8787),host='127.0.0.1:'+port
const read=name=>JSON.parse(fs.readFileSync(root+'data/'+name+'.json'))
const hasData=name=>fs.existsSync(root+'data/'+name+'.json')
let job,next=0,cached
// Read only the two credentials, outside the public directory. Pick up edits without a restart.
function credentials(){
  let local={}
  try{
    local=parseEnv(fs.readFileSync(new URL('./api-keys.env',import.meta.url),'utf8'))
  }catch(e){
    if(e.code!=='ENOENT')throw e
  }
  return {
    ai:process.env.OPENAI_API_KEY||local.OPENAI_API_KEY,
    aero:process.env.FLIGHTAWARE_API_KEY||local.FLIGHTAWARE_API_KEY
  }
}
async function refresh(){
  if(!cached||Date.now()-cached.at>120000)cached={at:Date.now(),result:context()}
  return cached.result
}
async function run(job,limit,key){
  const ctx=refresh()
  const request=async url=>{
    if(next>Date.now())await sleep(next-Date.now())
    if(job.cancel)throw Error('Stopped')
    next=Date.now()+6100
    const r=await fetch('https://aeroapi.flightaware.com/aeroapi'+url,{
      headers:{'x-apikey':key,accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(20000)})
    if(r.status===404&&url.includes('/route'))return {}
    if(!r.ok)throw Error('FlightAware HTTP '+r.status+(r.status===429?' · rate limit':r.status===403?' · check plan access':''))
    return r.json()
  }
  const result=await importTraffic({nav:read('nasr'),map:read('map'),limit,request,progress:p=>job.progress=p,cancel:()=>job.cancel})
  job.result={...result,context:await ctx}
  job.done=true
}
const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
  res.setHeader('X-Content-Type-Options','nosniff')
  function json(data,status=200){
    res.writeHead(status,{'Content-Type':'application/json'})
    res.end(JSON.stringify(data))
  }
  if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host)return json({error:'Loopback only'},403)
  try{
    const route=new URL(req.url,'http://'+host).pathname
    if(route==='/data/map.json'&&!hasData('map'))return json({us:[],lakes:[],borders:[],unavailable:true})
    if(route.startsWith('/api/')){
      if(req.method!=='POST'||req.headers['content-type']!=='application/json'||req.headers.origin!=='http://'+host)return json({error:'Invalid request'},403)
      let body=''
      for await(const chunk of req){body+=chunk;if(body.length>120000)return json({error:'Request too large'},413)}
      const args=JSON.parse(body)
      if(route==='/api/status'){
        const {ai,aero}=credentials()
        return json({aero:!!aero,ai:!!ai,model,job:!!job})
      }
      if(route==='/api/context')return json(await refresh())
      if(route==='/api/import'){
        if(!hasData('nasr')||!hasData('map'))return json({error:'National navigation data unavailable.'},503)
        if(job&&!job.done)return json({error:'An import is running.'},409)
        const key=args.key||credentials().aero
        if(!key||!args.confirm||!Number.isInteger(args.limit)||args.limit<1||args.limit>15000)return json({error:'Set the page budget, key and billing acknowledgment.'},400)
        job={done:false,progress:{used:0,count:0},limit:args.limit}
        const current=job
        run(job,args.limit,key).catch(()=>{current.done=true;current.error='Import failed. Check the network or provider.'})
        return json({ok:true})
      }
      if(route==='/api/stop'&&job)job.cancel=true
      if(route==='/api/job'||route==='/api/stop')return json(job||{})
      if(route==='/api/manuals'){
        const ids=Array.isArray(args.ids)?args.ids.slice(0,12):centerSearch(String(args.query||'')).map(p=>p.id)
        return json({passages:ids.map(source).filter(Boolean)})
      }
      if(route==='/api/fleet/verified'){
        const file=new URL('./data/fleet-luna-20261113-v1/verified.json.gz',import.meta.url)
        if(!fs.existsSync(file))return json({available:false})
        const data=fs.readFileSync(file)
        const saved=JSON.parse(gunzipSync(data))
        const fingerprint=createHash('sha256').update(fs.readFileSync(root+'ztl/fleet.json')).digest('hex')
        if(saved.provider!=='luna'||saved.sourceHash!==fingerprint)return json({available:false})
        res.writeHead(200,{'Content-Type':'application/json','Content-Encoding':'gzip'})
        return res.end(data)
      }
      if(route==='/api/fleet/proposal'){
        if(args.confirm!==true)return json({error:'Paid review requires confirmation.'},403)
        const key=credentials().ai
        if(!key)return json({error:'No local model key configured.'},400)
        return json(await fleetProposal(key,args.packet))
      }
      if(route==='/api/controller/context'){
        const packet=requestBody(args.id)
        return packet?json(packet):json({error:'No archived request for this case.'},404)
      }
      if(route==='/api/controller/status'){
        const start=Number.isInteger(args.from)&&args.from>=0?args.from:count()
        return json({...runState,model,running:!!worker,count:count(),entries:saved(start)})
      }
      if(route==='/api/controller/stop'){
        worker?.postMessage('stop')
        return json({ok:true})
      }
      if(route==='/api/controller'){
        const key=credentials().ai
        if(!key||args.confirm!==true)return json({error:'Configure the key and confirm escalation.'},400)
        if(worker)return json({error:'A controller run is already active.'},409)
        if(!Array.isArray(args.ids)||!args.ids.length||args.ids.some(i=>!Number.isInteger(i)||!queue[i]))return json({error:'Invalid encounter selection.'},400)
        const completed=new Set(saved().map(x=>x.audit.key))
        const ids=[...new Set(args.ids)].filter(i=>!completed.has(i)).sort((a,b)=>a-b)
        runState={ids,started:Date.now(),total:ids.length,done:0,escalated:0,applied:0,finished:false}
        worker=new Worker(new URL('./dispatch.js',import.meta.url),{workerData:{hybrid:true,key,ids}})
        worker.on('message',m=>Object.assign(runState,m))
        worker.on('error',()=>{runState.error='Controller worker failed'})
        worker.on('exit',()=>{worker=null;runState.finished=true})
        return json({ok:true,total:ids.length})
      }
      if(route==='/api/review'){
        const key=args.key||credentials().ai
        if(!key||!args.cases?.length||args.cases.length>20)return json({error:'Provide an OpenAI key and 1–20 encounters.'},400)
        const detections=[];return json({results:await analyze(key,args.cases,fetch,detections),detections})
      }
      return json({error:'Unknown endpoint'},404)
    }
    const file=path.join(root,route==='/'?'index.html':route)
    const type={'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'}[path.extname(file)]
    if(req.method!=='GET'||!type||!file.startsWith(root)||!fs.existsSync(file))return json({},404)
    res.writeHead(200,{'Content-Type':type});fs.createReadStream(file).pipe(res)
  }catch(e){json({error:e.message.startsWith('OpenAI HTTP')?e.message:'Request failed. Check network connectivity and input.'},400)}
})
server.listen(port,'127.0.0.1',()=>console.log('Airheart is running at http://'+host))
