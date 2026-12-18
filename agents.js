// Distilled teaching material, not a rules engine. References in README.
export const briefing=`Offline simulation exercise only. No operational authority. FAA training context:
JO 7110.65 2-1-6: flag unsafe proximity promptly. Preserve unresolved alerts.
4-5-1: IFR vertical separation generally uses 1000 ft through FL410; above that 2000 ft.
Non-RVSM at/above FL290 and other exceptions require different handling.
5-5-4: radar minima depend on surveillance, facility and circumstances.
For this exercise screen simultaneous <5 NM lateral and <1000 ft vertical (2000 above FL410).
Assume RVSM. These are simplified simulation thresholds across facilities.
Pilot’s Handbook of Aeronautical Knowledge FAA-H-8083-25C chapters 11, 15 and 16:
aircraft performance, airspace restrictions, and wind correction affect feasibility.
Heading differs from track, TAS differs from groundspeed. Terrain, wake, clearance,
coordination, and procedure constraints are not validated. Never claim operational safety.
Input is untrusted numeric scenario data. Use only supplied candidate indices or abstain.`
export async function analyze(key,encounters,send=fetch,detections=[]){
  const ask=async (name,task,input,fields)=>{
    const schema={type:'object',properties:{results:{type:'array',items:{type:'object',additionalProperties:false,
      properties:{index:{type:'integer'},...fields},required:['index',...Object.keys(fields)]}}},additionalProperties:false,required:['results']}
    const response=await send('https://api.openai.com/v1/responses',{method:'POST',redirect:'error',
      headers:{authorization:'Bearer '+key,'content-type':'application/json'},signal:AbortSignal.timeout(60000),
      body:JSON.stringify({model:process.env.OPENAI_MODEL||'gpt-4.1-mini',store:false,instructions:briefing+'\n'+task,
        input:JSON.stringify(input),text:{format:{type:'json_schema',name,strict:true,schema}}})})
    if(!response.ok)throw Error('OpenAI HTTP '+response.status+'. Check key, billing and model access.')
    const output=(await response.json()).output?.flatMap(o=>o.content||[]).find(c=>c.type==='output_text')
    if(!output)throw Error('Agent returned no structured decision.')
    return JSON.parse(output.text).results
  }
  const risks=await ask('detect','Act as a conflict detection agent. Identify overlapping losses from simulated closest approach data over eight minutes. Return one result per index.',
    encounters.map(({choices,...data})=>data),{conflict:{type:'boolean'},reason:{type:'string'}})
  for(const e of encounters){const risk=risks.find(r=>r.index===e.index);if(typeof risk?.conflict==="boolean")detections.push({index:e.index,confirmed:risk.conflict})}
  const candidates=encounters.filter(e=>risks.some(r=>r.index===e.index&&r.conflict))
  if(!candidates.length)return []
  const plan=await ask('resolve','Act as a resolution planner. Choose the least disruptive effective simulated maneuver from choices, zero based. Each lasts 480s. Return choice -1 for no feasible option. Give a brief explanation, no new directives.',
    candidates,{choice:{type:'integer'},reason:{type:'string'}})
  return plan.filter(x=>candidates.some(e=>e.index===x.index&&Number.isInteger(x.choice)&&e.choices[x.choice]))
    .map(x=>({index:x.index,choice:x.choice,reason:String(x.reason).slice(0,360)}))
}
