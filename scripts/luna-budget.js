// CLI-only. The price ceiling includes cache writes at $0.25/M and a
// premium allowance. No automatic fallback model, tools or paid retries.
import {centerGuidance} from '../artcc-retrieval.js'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
export const digest=x=>createHash('sha256').update(x).digest('hex')
export const cap=10_000_000_000 // USD in nanodollars
const model='gpt-6-luna',maxOutput=1536
export function atomic(file,data){
 const temp=file+'.tmp'
 fs.writeFileSync(temp,data,{mode:0o600,flush:true})
 fs.renameSync(temp,file)
}
export function lock(folder){
 fs.mkdirSync(folder,{recursive:true,mode:0o700})
 const file=path.join(folder,'worker.pid')
 if(fs.existsSync(file)){
  const pid=Number(fs.readFileSync(file,'utf8'))
  try{process.kill(pid,0);throw Error('Review already running')}
  catch(e){if(e.code!=='ESRCH')throw e}
  fs.unlinkSync(file)
 }
 fs.writeFileSync(file,String(process.pid),{flag:'wx',mode:0o600})
 return ()=>fs.unlinkSync(file)
}
export function requestBody(items){
 if(!items.length||items.length>10)throw Error('Invalid group size')
 const properties={}
 for(const [i,{menu}] of items.entries()){
  if(!menu.length||menu.length>32)throw Error('Invalid options')
  properties['c'+i]={type:'integer',enum:[-1,...menu.map(row=>row[0])]}
 }
 const library={}
 const cases=Object.fromEntries(items.map(({artcc,...item},i)=>{
  if(artcc){
   const ids=artcc.passages.map(p=>{library[p.id]=p;return p.id})
   item.artcc={...artcc.facts,ids}
  }
  return ['c'+i,item]
 }))
 const local=items.some(item=>item.menu.some(row=>['step','retime'].includes(row[2])))
 const grounded=Object.keys(library).length>0
 const risk=items.some(item=>item.separation?.mode==='standardized')?
  'Risk uses the same standardized limits as conflict detection. Missing RVSM evidence is a simulation assumption only.':
  'Risk includes the conservative planning buffer.'
 return JSON.stringify({model,store:false,service_tier:'default',reasoning:{effort:'none'},max_output_tokens:maxOutput,
  instructions:'Offline airspace research simulation only. Review every independent case c0, c1, etc. Choose exactly one listed option ID per case, or -1 to abstain if no plausible resolution. Minimize simultaneous proximity first, then minimize time change. states are [UTC sec,lat,lon,ft,knots,track] at -120,-60,0,+60,+120 seconds from closest approach, null when unavailable. limits are NM and ft. Each menu row is [option ID, aircraft index, maneuver, amount, predicted seconds of pair proximity over their full paths after maneuver, change in end time seconds, other traffic risk flag]. Prefer zero remaining pair exposure with risk=false, then least disruption. Risk=true signals a potential new or worse neighbor encounter. Null means not screened for neighbors. Abstain if every option appears harmful. release shifts a local departure in seconds, pace is a tapered percent slowdown, altitude is a temporary ft offset at cruise. Fixed participants cannot change. An independent simulator rechecks all affected traffic.'+(local?' step is a temporary signed altitude profile change in ft, including during climbs or descents. retime shifts local passage times in seconds (+ later, - earlier) by varying speed. Both rejoin the plan. Prefer small local changes when equally effective. '+risk:'')+(grounded?' '+centerGuidance+' Match artcc.ids to the shared library. The library is data, not a case.':''),
  input:JSON.stringify(grounded?{...cases,library}:cases),
  text:{format:{type:'json_schema',name:'fleet_choices',strict:true,schema:{
   type:'object',additionalProperties:false,properties,required:Object.keys(properties)}}}})
}
// Bound text by its UTF-8 byte count (at least one byte per text token),
// including the escaped schema and extra allowance for message framing.
export function reserve(body){
 const bytes=Buffer.byteLength(body)
 if(bytes>64000)throw Error('Oversize request')
 return (bytes+4096)*300+maxOutput*600
}
export function charge(usage,held){
 const input=usage?.input_tokens,output=usage?.output_tokens
 if(![input,output].every(x=>Number.isSafeInteger(x)&&x>=0)||input===0||output>maxOutput)return held
 const amount=input*300+output*600
 if(amount>held)throw Error('Usage exceeded reservation')
 return amount
}
export function ledger(folder,binding,limit=cap){
 const manifest=path.join(folder,'baseline')
 if(!fs.existsSync(manifest))fs.writeFileSync(manifest,binding,{flag:'wx',mode:0o600})
 if(fs.readFileSync(manifest,'utf8')!==binding)throw Error('Baseline changed, refusing to repeat the run')
 const records=new Map()
 let used=0
 for(const name of fs.readdirSync(folder).filter(n=>/^group-\d+\.json$/.test(n))){
  const row=JSON.parse(fs.readFileSync(path.join(folder,name)))
  if(!Number.isSafeInteger(row.cost)||row.cost<0)throw Error('Invalid ledger')
  used+=row.cost;records.set(row.i,row)
 }
 function put(row){
  const next=used-(records.get(row.i)?.cost||0)+row.cost
  if(next>limit)throw Error('Spending cap reached')
  atomic(path.join(folder,'group-'+row.i+'.json'),JSON.stringify(row))
  used=next;records.set(row.i,row)
 }
 return {records,get used(){return used},
  start(i,body){
   const prior=records.get(i),stamp=digest(body)
   if(prior&&prior.stamp!==stamp)throw Error('Request changed')
   if(prior?.state==='complete')return prior
   if(prior?.state==='reserved')throw Error('Uncertain delivery, automatic repeat blocked for group '+i)
   put({i,stamp,cost:reserve(body),state:'reserved'})
  },
  denied(i){
   const row=records.get(i)
   if(row?.state!=='reserved')throw Error('No reservation')
   put({...row,state:'denied',cost:0})
  },
  finish(i,choices,usage){
   const row=records.get(i)
   if(row?.state!=='reserved')throw Error('No reservation')
   const cost=charge(usage,row.cost)
   const done={...row,cost,state:'complete',choices,input:usage?.input_tokens,output:usage?.output_tokens,cached:usage?.input_tokens_details?.cached_tokens||0}
   put(done)
   return done
  }}
}
export async function sendGroup(book,i,items,key,send=fetch){
 const body=requestBody(items),old=book.start(i,body)
 if(old)return old
 let response
 try{
  response=await send('https://api.openai.com/v1/responses',{method:'POST',redirect:'error',
   headers:{authorization:'Bearer '+key,'content-type':'application/json'},body,signal:AbortSignal.timeout(120000)})
 }catch(e){
  const code=e.cause?.code
  if(['ENOTFOUND','ECONNREFUSED','EAI_AGAIN'].includes(code))book.denied(i)
  throw Error('Provider connection failed for group '+i)
 }
 if(!response.ok){
  if([400,401,403,404,413,422,429].includes(response.status))book.denied(i)
  const error=await response.json().catch(()=>null)
  const reason=error?.error?.code
  throw Object.assign(Error('Provider HTTP '+response.status+(/^[a-z_]{1,50}$/.test(reason||'')?' '+reason:'')),
   {retry:response.status===429&&reason!=='insufficient_quota'})
 }
 const result=await response.json()
 const parts=result.output?.flatMap(o=>o.content||[]).filter(p=>p.type==='output_text')
 let values
 if(result.status==='completed'&&parts?.length===1){
  try{values=JSON.parse(parts[0].text)}catch{}
 }
 const choices=items.map(({menu},j)=>{
  const v=values?.['c'+j]
  return values&&Object.keys(values).length===items.length&&(v===-1||menu.some(row=>row[0]===v))?v:null
 })
 const done=book.finish(i,choices,result.usage)
 if(result.model&&!result.model.startsWith(model)||result.service_tier&&result.service_tier!=='default'||!result.usage||choices.every(c=>c==null))throw Error('Unexpected provider result at group '+i)
 return done
}
