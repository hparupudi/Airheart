import {vertical,radar,procedure,rules,wake} from './separation-rules.js'
export {minima,insideLimits} from './separation-rules.js'
const finite=Number.isFinite
const valid=x=>finite(x)&&x>=0
export const classes=['COMPLIANT','SUSPECTED_VIOLATION','INDETERMINATE','INSUFFICIENT_TELEMETRY','CONFIRMED_VIOLATION']
export function aircraft(input){
 if(input?.id==null)throw Error('Missing aircraft identifier')
 const fields='call type lat lon baro geometric speed heading track rate history prediction wake rules phase airspace facility runway approach departure rvsm clearance coordination quality formation'.split(' ')
 return {id:input.id,...Object.fromEntries(fields.map(k=>[k,input[k]??null]))}
}
// A positive evidence record must have a source, a bounded validity interval
// and a unique applicable pair. Overlap is ambiguous, never last-writer-wins.
export const pairKey=ids=>JSON.stringify(ids.map(String).sort())
export function evidenceAt(records,ids,t,side){
 const matches=records?.filter(r=>r.side===side&&r.source&&r.verified===true&&Array.isArray(r.ids)&&
  pairKey(r.ids)===pairKey(ids)&&finite(r.start)&&finite(r.end)&&r.start<=t&&t<r.end)||[]
 if(matches.length!==1)return {}
 return matches[0]
}
export function margin(nm,ft,h,v,error){
 if(h===0||nm-error.nm>=h||v>0&&ft-error.ft>=v)return 'outside'
 if(nm+error.nm<h&&(!v||ft+error.ft<v))return 'inside'
 return 'marginal'
}
// Inputs are simultaneous. c contains verified pair facts, never model text.
export function assess(a,b,nm,ft,c={},error={nm:0,ft:0},stage='full'){
 const missing=[],ids=[],add=id=>{if(!ids.includes(id))ids.push(id)}
 const full=stage==='full',both=[a,b],z=Math.max(a.baro,b.baro)
 let h=null,v=null,seconds=null,elapsed=null,context='Unknown service'
 const quality=both.every(x=>x.id!=null&&finite(x.baro)&&x.quality?.valid!==false&&
  (x.lat==null||finite(x.lat)&&Math.abs(x.lat)<=90)&&(x.lon==null||finite(x.lon)&&Math.abs(x.lon)<=180))&&
  [nm,ft,error.nm,error.ft].every(valid)
 const w=full?wake(c.wake):{h:0}
 const r=radar(c,z),formation=c.formationUnit===true&&c.authorized===true&&c.established===true
 if(formation&&stage!=='radar'){
  add('formation');context='Formation unit';h=0
 }else{
  if(!both.every(x=>['IFR','VFR'].includes(x.rules)))missing.push('flight rules')
  if(c.altitudesVerified!==true)missing.push('comparable verified altitudes')
  if(!r&&(c.procedure!=='procedural'||stage==='radar'))missing.push('identified surveillance mode / coverage')
  if(c.coordinated!==true)missing.push('control / coordination')
  if(both.every(x=>x.rules==='IFR')){
   add('vertical')
   const negative=both.some(x=>['negative','degraded'].includes(x.rvsm))
   v=vertical(a.baro,b.baro,negative,c)
   if(!negative&&Math.min(a.baro,b.baro)>=29000&&z<=41000&&ft+error.ft>=1000&&ft-error.ft<2000&&
     !both.every(x=>x.rvsm==='approved'))missing.push('RVSM status')
   if(z>60000&&typeof c.militaryPair!=='boolean')missing.push('military status')
   if(z>45000&&typeof c.oceanicSupersonic!=='boolean')missing.push('regime')
   if(r){add(r.id);h=r.h;context=rules[r.id].name}
   if(c.procedure&&stage!=='radar'){
    const p=procedure(c,a,b,z,nm,ft,w)
    if(p){
     add(c.procedure);context=rules[c.procedure].name
     h=p.h;seconds=p.seconds??null;elapsed=p.elapsed??null
    }else missing.push('verified '+c.procedure+' eligibility / authorization')
   }
  }else if(both.some(x=>x.rules==='IFR')&&both.some(x=>x.rules==='VFR')&&
    ['B','C'].includes(c.service)&&both.every(x=>x.airspace===c.service)&&r?.id==='terminal'){
   context='Class '+c.service+' mixed';add('mixed');v=500
   const other=both.find(x=>x.rules==='IFR')
   if(c.service==='B'&&(!valid(c.weightLb)||typeof c.jet!=='boolean'||c.weightId!==other.id))missing.push('weight and propulsion')
   else if(c.isr!==false)missing.push('non-ISR lateral service')
   else if(c.service==='B'&&(c.jet||c.weightLb>19000))h=1.5
   else if(c.resolved===true&&(nm-error.nm>=1.5||c.assignedCourses===true||c.localPattern===true))h=0
   else if(ft-error.ft<500)missing.push('target resolution and assigned courses')
   else h=0
  }else if(!missing.includes('flight rules'))missing.push('supported service')
  if(c.formationUnit&&!formation)missing.push('verified formation membership')
  if(!w)missing.push('wake applicability / categories')
  if(w?.seconds||w?.h)add(w.seconds?'takeoff':'wake')
  for(const x of both)if(x.formation){
   if(x.formation!=='standard'||!h||c.procedure)missing.push('formation perimeter')
   else{h++;add('formation')}
  }
 }
 if(!formation&&h==null&&!missing.length)missing.push('applicable minimum')
 const status=h==null?'unknown':margin(nm,ft,h,v,error)
 const wakeStatus=w?.h?margin(nm,ft,w.h,null,error):null
 const timeFail=elapsed<seconds||w?.elapsed<w?.seconds
 const inside=status==='inside'||wakeStatus==='inside'||timeFail
 const marginal=!inside&&(status==='marginal'||wakeStatus==='marginal')
 const classification=!quality?classes[3]:missing.length||marginal?classes[2]:!inside?classes[0]:
  c.independentFinding?.verified===true&&c.independentFinding.reference&&c.independentFinding.operational===true?classes[4]:classes[1]
 const rationale=!quality?'Unsupported track interval':missing.length?'Missing '+missing.join(', '):
  marginal?'Uncertainty spans the boundary':timeFail?'Required time interval unmet':wakeStatus==='inside'?'Wake distance unmet':
   inside?'Simultaneous separation shortfall':'Applicable separation established'
 return {context,h,v,seconds,elapsed,wake:w??null,missing,classification,rationale,quality,error,status,wakeStatus,
  rules:ids,sources:ids.map(id=>rules[id].source),finding:classification===classes[4]?c.independentFinding.reference:null}
}
