// Pure JS inference for Airheart's bulk Center review. No provider, network or native dependencies.
export const schema='airheart-center-ppo-v1'
const kinds=['altitude','pace','release','retime','step']
const units=[2000,9,300,45,4000]
const topics=['eram','vertical','level','vacating','interim','interimDirective','speed','consent',
 'airspeed','wake','compression','safety','resolution','edst','handoff','receiving','coordination','advisories']
const flag=x=>x?1:0
const oneHot=(list,v)=>list.map(k=>flag(k===v))
const valid=(ok,what)=>{if(!ok)throw Error('Invalid '+what)}
const clip=x=>Math.max(-3,Math.min(3,x))
const sincos=t=>[Math.sin(t),Math.cos(t)]
// Accept either the grounded packet or its serialized Luna case with library references.
export function encode(item){
 const {aircraft,limits,menu,separation,artcc}=item
 valid(aircraft.length===2&&menu.length>0&&menu.length<=32&&limits.length===2,'case')
 const a=artcc?.facts??artcc,ids=a?.ids??artcc?.passages?.map(p=>p.id)??[]
 const state=[limits[0]/10,limits[1]/2000,flag(separation.mode==='standardized'),flag(artcc),
  ...oneHot(['similar tracks','opposing tracks','crossing tracks'],a?.geometry),
  flag(a?.levelChange),flag(a?.nearBoundary),flag(a?.classification==='INDETERMINATE'),
  (a?.missing?.length??0)/10,...topics.map(t=>flag(ids.some(id=>id.endsWith('-'+t))))]
 for(const [i,f] of aircraft.entries()){
  valid(f.states.length===5&&typeof f.fixed==='boolean','track')
  const m=separation.members[i]
  state.push(flag(f.fixed),...oneHot(['IFR','VFR',null],m.rules),
   ...oneHot(['approved','negative','degraded',null],m.rvsm),...oneHot([...'ABCDEFGHI',null],m.cwt),
   flag(m.modeledSector),Number(m.modeledSector?.split(' ')[1]??0)/100)
  for(const p of f.states){
   if(p===null){state.push(...Array(9).fill(0));continue}
   valid(p.length===6&&p.every(Number.isFinite),'sample')
   const [t,y,x,z,v,h]=p
   state.push(1,...sincos(t*Math.PI/43200),(y-34)/5,(x+84)/6,z/41000,v/600,...sincos(h*Math.PI/180))
  }
 }
 for(let k=0;k<5;k++){
  const [p,q]=aircraft.map(f=>f.states[k])
  state.push(...(p&&q?[(p[1]-q[1])*6,(p[2]-q[2])*5,(p[3]-q[3])/2000,(p[4]-q[4])/250]:[0,0,0,0]))
 }
 const actions=[],choices=[-1]
 let clear=0
 for(const row of menu){
  const [id,i,kind,amt,exposure,delay,risk]=row
  const family=kinds.indexOf(kind)
  valid(row.length===7&&Number.isInteger(id)&&id>=0&&!choices.includes(id)&&[0,1].includes(i)&&
   !aircraft[i].fixed&&family>=0&&[amt,exposure,delay].every(Number.isFinite)&&exposure>=0&&
   [null,false,true].includes(risk),'menu row')
  choices.push(id)
  const magnitude=amt/units[family]
  clear+=flag(exposure===0&&risk===false)
  actions.push([0,...oneHot([0,1],i),...oneHot(kinds,kind),magnitude,Math.abs(magnitude),
   flag(exposure===0),Math.log1p(exposure)/5,delay/300,Math.abs(delay)/300,...oneHot([false,true,null],risk)])
 }
 state.push(menu.length/32,clear/menu.length,flag(clear>0))
 actions.unshift([1,...Array(actions[0].length-1).fill(0)])
 valid(state.every(Number.isFinite),'observation')
 return {state:state.map(clip),actions:actions.map(row=>row.map(clip)),choices}
}

export function createPolicy(model){
 valid(model.schema===schema,'policy version')
 const {stateDim,actionDim,layers}=model
 const layer=(key,input,output)=>{
  const {weight,bias}=layers[key]
  valid(weight.length===output&&bias.length===output&&bias.every(Number.isFinite)&&
   weight.every(row=>row.length===input&&row.every(Number.isFinite)),key)
  return x=>weight.map((row,i)=>row.reduce((s,w,j)=>s+x[j]*w,bias[i]))
 }
 const a=layers.state.bias.length,b=layers.hidden.bias.length
 valid(a>=1&&a<=512&&b>=1&&b<=512,'network widths')
 const proj=layer('state',stateDim,a),hidden=layer('hidden',a+actionDim,b),head=layer('logit',b,1)
 function scores(item){
  const {state,actions,choices}=encode(item)
  valid(state.length===stateDim&&actions[0].length===actionDim,'input size')
  const z=proj(state).map(Math.tanh)
  const logits=actions.map(row=>head(hidden(z.concat(row)).map(Math.tanh))[0])
  valid(logits.every(Number.isFinite),'logits')
  return {choices,logits}
 }
 function propose(caseId,item){
  const {logits,choices}=scores(item)
  return {caseId,choice:choices[logits.indexOf(Math.max(...logits))]}
 }
 return {scores,propose}
}
