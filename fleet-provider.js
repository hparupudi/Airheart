import {steps,retimings} from './public/ztl/fleet-profiles.js'
import {centerContext,centerGuidance} from './artcc-retrieval.js'
import {model} from './controllers.js'

// The loopback route accepts only one bounded, numeric simulation case.
// Never relay arbitrary user text, controller prompts, requests or logs.
export async function fleetProposal(key,packet,send=fetch){
 const {caseId,utcSeconds,slantFt,limits,aircraft,options}=packet
 const tuple=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(Number.isFinite)
 if(typeof caseId!=='string'||!/^fleet-ztl-20261113-v1-\d{1,5}-\d{1,5}-\d{1,9}$/.test(caseId)||
  !Number.isFinite(utcSeconds)||!Number.isFinite(slantFt)||!tuple(limits,2)||
  !Array.isArray(aircraft)||aircraft.length!==2||aircraft.some(a=>typeof a.fixed!=='boolean'||
   !Array.isArray(a.states)||a.states.length!==5||!a.states.every(s=>s===null||tuple(s,6)))||
  !Array.isArray(options)||!options.length||options.length>32||options.some(o=>![0,1].includes(o.aircraft)||
   aircraft[o.aircraft].fixed||Object.keys(o).length!==2||
   !(steps.includes(o.stepFt)||retimings.includes(o.retimeSec)||[-1000,-2000].includes(o.offsetFt)||Number.isInteger(o.shiftSeconds)&&Math.abs(o.shiftSeconds)<=300)))throw Error('Invalid Fleet Plan case')
 const input={caseId,utcSeconds,slantFt,limits,aircraft:aircraft.map(({fixed,states})=>({fixed,states})),options}
 // The client can flag a modeled Center window but cannot supply excerpts or prompts.
 const center=packet.artcc===true&&input.aircraft.every(a=>a.states[2])
 if(center)input.artcc=centerContext(input,{compact:true})
 const schema={type:'object',additionalProperties:false,required:['caseId','choice'],properties:{
  caseId:{type:'string',enum:[caseId]},choice:{type:'integer',enum:[-1,...options.keys()]}}}
 const response=await send('https://api.openai.com/v1/responses',{method:'POST',redirect:'error',
  headers:{authorization:'Bearer '+key,'content-type':'application/json'},signal:AbortSignal.timeout(120000),
  body:JSON.stringify({model,store:false,max_output_tokens:2048,input:JSON.stringify(input),
   instructions:'Offline research simulation only. Select one zero-based option to avoid the modeled proximity, or -1 to abstain. Samples are [UTC seconds, latitude, longitude, altitude ft, knots, course] each minute from -120 to +120 seconds. Limits are NM and ft. shiftSeconds moves the departure. offsetFt is a temporary level-cruise deviation peaking at closest approach and tapering to zero 180 s either side. stepFt temporarily changes the altitude profile in feet. retimeSec shifts passage times locally in seconds using speed changes. Both rejoin the original trajectory. Fixed traffic cannot change. All proposals undergo independent verification.'+(center?' '+centerGuidance:''),
   text:{format:{type:'json_schema',name:'fleet_option',strict:true,schema}}})})
 if(!response.ok)throw Error('Fleet provider unavailable')
 const result=await response.json(),parts=result.output?.flatMap(o=>o.content||[]).filter(p=>p.type==='output_text')
 if(result.status!=='completed'||parts?.length!==1)throw Error('Incomplete proposal')
 const reply=JSON.parse(parts[0].text)
 if(reply?.caseId!==caseId||Object.keys(reply).length!==2||!schema.properties.choice.enum.includes(reply.choice))return {caseId,choice:null}
 return {caseId,choice:reply.choice}
}
