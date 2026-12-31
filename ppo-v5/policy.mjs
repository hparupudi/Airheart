// A shared actor is run by the two owners. Each has separate local traffic.
import {predict,probe,near,envelope} from './environment.mjs'
const rad=Math.PI/180
const clip=x=>Math.max(-3,Math.min(3,x))
const row=(tr,other)=>{
 const p=tr.intent.path[0],q=other.intent.path[0]
 return [1,(q[1]-p[1])*3,(q[2]-p[2])*2.5,(q[3]-p[3])/3000,q[4]/500,
  Math.sin(q[5]*rad),Math.cos(q[5]*rad),other.vz/30,+other.editable,+other.executing]
}
function local(tr,peer,net,hit,now,mode,second){
 const p=tr.intent.path[0]
 const state=[p[3]/40000,p[4]/500,Math.sin(p[5]*rad),Math.cos(p[5]*rad),tr.vz/30,
  +(mode==='context'),+(peer.owner===tr.owner),+second,(hit.entry-now)/300,hit.nm/5,hit.feet/2000,
  tr.owner.traffic.size/15,tr.level/8,tr.steady/8,...row(tr,peer)]
 const local=[],other=[]
 for(const a of net.tracks.values()){
  if(a===tr)continue
  const own=a.owner===tr.owner
  if(!own&&a!==peer&&!near(tr.intent,a.intent,true))continue
  const x=row(tr,a)
  ;(own?local:other).push([x[1]**2+x[2]**2+x[3]**2,x])
 }
 // Ownship + fourteen assigned tracks, six nearby other-owner tracks, and explicit peer.
 for(const [tracks,k] of [[local,14],[other,6]]){
  tracks.sort((a,b)=>a[0]-b[0])
  for(let i=0;i<k;i++)state.push(...(tracks[i]?.[1]??Array(10).fill(0)))
 }
 return state.map(clip)
}
const kind=['altitude','heading','speed','sequence']
const norm=o=>o?o.change/({altitude:2000,heading:20,speed:35,sequence:40}[o.kind]):0
const describe=o=>[+!o,...kind.map(k=>+(o?.kind===k)),norm(o)]
function options(tr,peer,now,hit,net){
 const options=[null]
 if(tr.editable&&!tr.executing){
  for(const o of tr.owner.choices(tr,peer.intent,now,hit.entry)){
   if(o.end<=now+600&&o.end<86400)options.push(o)
  }
 }
 return options.map(o=>({o,path:o?predict(tr,now,600,o):tr.intent.path})).filter(({o,path})=>{
  if(!o)return true
  const box=envelope(tr.f.id,path)
  for(const n of net.tracks.values()){
   if(n===tr||n===peer||!near(box,n.intent,true))continue
   if(probe(path,n.intent.path,8,2000))return false
  }
  return true
 })
}
function dot(layer,input){
 return layer.weight.map((w,i)=>{
  let s=layer.bias[i]
  for(let j=0;j<input.length;j++)s+=w[j]*input[j]
  return s
 })
}
export function scores(layers,state,actions){
 const h=dot(layers.state,state).map(Math.tanh)
 return actions.map(a=>dot(layers.head,dot(layers.hidden,h.concat(a)).map(Math.tanh))[0])
}
function decide(layers,state,actions,random){
 const logits=scores(layers,state,actions),max=Math.max(...logits)
 const weights=logits.map(x=>Math.exp(x-max)),sum=weights.reduce((s,v)=>s+v,0)
 let a=logits.indexOf(max)
 if(random){
  let v=random()*sum
  a=weights.findIndex(x=>(v-=x)<=0)
  if(a<0)a=weights.length-1
 }
 return {state,actions,a,logp:logits[a]-max-Math.log(sum)}
}
// Autoregressive joint proposal. Both participants can move. A peer's projected
// response may make an otherwise insufficient first action feasible.
export function propose(env,net,x,y,now,hit,layers,random){
 const A=options(x,y,now,hit,net),B=options(y,x,now,hit,net)
 if(A.length+B.length===2)return
 const feasible=A.map(a=>B.map(b=>!probe(a.path,b.path,5.35,1100)))
 const lead=A.map((a,i)=>({i,...a})).filter(a=>!a.o||feasible[a.i].some(Boolean))
 if(lead.length===1&&!feasible[0].some(Boolean))return
 const feature=(o,prior,solo,num)=>[...describe(o),...describe(prior),+solo,num/8,
  (o?.end-now||0)/600,Math.abs(norm(o))]
 const left=decide(layers,local(x,y,net,hit,now,env.mode,false),
  lead.map(a=>feature(a.o,null,feasible[a.i][0],feasible[a.i].filter(Boolean).length)),random)
 const a=lead[left.a]
 const follow=B.map((b,i)=>({i,...b})).filter(b=>(!a.o&&!b.o)||feasible[a.i][b.i])
 const right=decide(layers,local(y,x,net,hit,now,env.mode,true),
  follow.map(b=>feature(b.o,a.o,feasible[0][b.i],follow.length)),random)
 const b=follow[right.a]
 return {decisions:[left,right],orders:[a.o,b.o],ids:[x.f.id,y.f.id],owners:[x.owner.desk,y.owner.desk],
  versions:[x.version,y.version],now,entry:hit.entry}
}
