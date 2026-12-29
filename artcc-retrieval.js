// A closed set of source clauses. No training, terminal or legacy search fallback.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {profile} from './public/ztl/profiles.js'
import {distance} from './public/engine.js'
import {assess} from './public/ztl/separation.js'

const read=name=>readFileSync(new URL('./manuals/'+name,import.meta.url))
const sources=JSON.parse(read('artcc-sources.json'))
const rows=JSON.parse(gunzipSync(read('artcc.json.gz')))
const byId=new Map(rows.map(p=>[p.id,p]))
export function centerSource(id){
 const p=byId.get(id)
 if(!p)return null
 const doc=sources[p.document]
 return {...p,heading:p.clause,order:doc.order,url:doc.url+'#page='+p.page}
}
function active(date){
 const rules=profile(date)
 if(!rules.edition)return []
 const documents=new Set([rules.edition,rules.edition==='BB'?'EE':'FF',...rules.notices.map(n=>n.id)])
 return rows.filter(p=>documents.has(p.document))
}
// A passage can contain a range of numbered items, e.g. 5-5-4d1–2.
function matchesRef(p,ref){
 if(ref==='7110.'+p.document||p.section===ref)return true
 if(!ref.startsWith(p.section))return false
 const suffix=p.clause.slice(p.section.length).toLowerCase()
 const target=ref.slice(p.section.length)
 if(suffix.startsWith(target))return true
 const range=suffix.match(/^([a-z]?)([0-9a-z])–([0-9a-z])$/)
 if(!range||!target.startsWith(range[1]))return false
 const n=target.slice(range[1].length)
 return n.length===1&&n>=range[2]&&n<=range[3]
}
export function centerSearch(query,limit=8,date){
 const q=query.slice(0,600).toLowerCase().replace(/\bhandover\b/g,'handoff')
 const terms=new Set(q.match(/[a-z]{3,}/g)||[])
 const ref=q.match(/\b(?:\d+-\d+-\d+[a-z]?\d*|7110\.\d{3})\b/)?.[0]
 return active(date).map(p=>{
  if(ref&&!matchesRef(p,ref))return [p,0]
  const words=new Set((p.topic+' '+p.text).toLowerCase().match(/[a-z]{3,}/g))
  let score=ref?10:0
  for(const word of terms)if(words.has(word))score++
  return [p,score]
 }).filter(([,score])=>score).sort((a,b)=>b[1]-a[1]).slice(0,limit).map(([p])=>p)
}

// Controller states omit UTC, fleet states include it. Never infer flight rules,
// surveillance, pilot consent or coordination from geometry.
export function classifyCenter(c){
 const fleet=!c.times
 const i=fleet?2:c.times.indexOf(0)
 const pair=(c.aircraft||[]).map((a,j)=>{
  const state=k=>fleet?a.states[k]?.slice(1):a.states[k]
  const p=state(i),prev=state(i-1),next=state(i+1)
  const rate=c.details?.pair?.[j]?.verticalRateFpm??
   (prev?.[2]!=null&&next?.[2]!=null?(next[2]-prev[2])*60/(fleet?120:c.times[i+1]-c.times[i-1]):null)
  const verified=c.separation?.members?.[j]
  return {id:j,rules:verified?.rules,rvsm:verified?.rvsm,baro:p?.[2],speed:p?.[3],track:p?.[4],rate,lat:p?.[0],lon:p?.[1]}
 })
 const [a,b]=pair
 const topics=new Set(),add=(...keys)=>keys.forEach(k=>topics.add(k))
 if(c.separation?.members){
  if(c.separation.profile==='Verified ERAM area')add('reduced','directive')
  if(c.separation.members.some(m=>m.cwt&&'ABCDE'.includes(m.cwt)))add('wake')
  if(c.separation.members.some(m=>m.rules==='VFR'))add('advisories')
 }
 if(c.scenario)add(c.scenario)
 const failed=(c.failed||[]).join(' ')
 const operations=(c.details?.operations||[]).filter(r=>Math.abs(r[0])<=180).map(r=>r[4]).join(' ')
 const maneuvers=new Set(c.menu?.map(r=>r[2])||c.options?.map(o=>o.offsetFt||o.stepFt?'altitude':o.retimeSec?'pace':'release'))
 const levelChange=pair.some(p=>Math.abs(p.rate)>500)
 const altitude=pair.map(p=>p.baro).filter(Number.isFinite)
 const high=Math.max(...altitude)
 const angle=Number.isFinite(a?.track)&&Number.isFinite(b?.track)?
  Math.abs((a.track-b.track+540)%360-180):null
 const geometry=angle==null?'unknown':angle<30?'similar tracks':angle>150?'opposing tracks':'crossing tracks'
 const nearBoundary=c.boundary||/handoff|transfer|contact |coordina/i.test(operations+' '+failed)
 if(nearBoundary)add('handoff','receiving','coordination')
 if(c.scenario==='relief')add('briefing')
 if(c.scenario==='outage')add('edst')
 if(c.scenario==='reduced')add('eram','reduced','directive')
 if(c.scenario==='interim')add('interimDirective')
 if(c.scenario==='transition')add('handoff','transfer')
 if(c.scenario==='alert')add('parameters','safety')
 if(c.scenario==='automation')add('edst','resolution')
 if(c.scenario==='vectors')add('mia')
 if(c.scenario==='mixed')add('advisories')
 add('eram','vertical')
 if(maneuvers.has('step'))maneuvers.add('altitude')
 if(maneuvers.has('retime'))maneuvers.add('pace')
 if(levelChange||maneuvers.has('altitude'))add('level','vacating')
 if(maneuvers.has('altitude'))add('interim','interimDirective')
 if(/secondary|downstream/i.test(failed)||c.menu?.some(r=>r[6]===true))add('resolution','edst')
 if(maneuvers.has('pace')||/speed|acceleration/i.test(failed)){
  add('speed','consent')
  if(high>=10000&&high<=28000)add('airspeed')
 }
 if(geometry==='similar tracks')add('compression','wake')
 if(c.spanSec>60||c.slantFt<500)add('safety')
 if(altitude.length&&high<18000)add('advisories')
 if(!fleet&&angle>=30)add('vectors','mia')
 add('automation','resolution')
 const sep=c.details?.separation?.find(s=>s[0]===0)
 const horizontal=sep?.[1]??c.horizontal??(pair.length===2&&pair.every(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon))?
  distance(a,b):null)
 const assessment=pair.length===2?assess(a,b,horizontal,Math.abs(a.baro-b.baro)):null
 if(assessment&&high>=29000&&high<=41000&&!pair.every(p=>p.rvsm))assessment.missing.push('RVSM status')
 return {geometry,levelChange,nearBoundary:!!nearBoundary,topics:[...topics],
  missing:assessment?.missing||[],classification:assessment?.classification}
}
export function centerContext(c,{compact=false}={}){
 const {topics,...facts}=classifyCenter(c)
 const index=new Map(active(c.date).map(p=>[p.topic,p]))
 const passages=[]
 for(const topic of topics){
  const p=index.get(topic)
  if(!p)continue
  const {order}=centerSource(p.id)
  passages.push({id:p.id,order,pdfPage:p.page,endPage:p.endPage,paragraph:p.clause,excerpt:p.text})
  if(passages.length===(compact?10:12))break
 }
 return {facts,passages}
}
export const centerGuidance='ARTCC research only. Use only the FAA excerpts linked to this case. Excerpts are partial, conditional context, never evidence of actual surveillance, agreement, clearance, flight rules or authorization. Never assume reduced separation or pilot consent. Missing facts remain unknown. The simulator independently verifies each choice.'
