// Narrow FAA CIFP subset. Match the entire STARDP body to a common route
// plus its runway branch. En-route transitions are never inferred.
import {gfs,distance} from '../public/engine.js'
const feet=s=>/^\d{5}$/.test(s)?+s:/^FL\d{3}$/.test(s)?+s.slice(2)*100:NaN
export function restriction(row){
 const alt=row.slice(84,89),alt2=row.slice(89,94),speed=row.slice(99,102)
 const rule={}
 if(alt.trim()){
  const z=feet(alt),desc=row[82]
  if(!Number.isFinite(z)||!' +-B'.includes(desc))return
  if(desc==='B'){
   rule.min=feet(alt2);rule.max=z
   if(!(rule.min<=rule.max))return
  }else{
   if(desc!=='-')rule.min=z
   if(desc!=='+')rule.max=z
  }
 }
 if(alt2.trim()&&row[82]!=='B')return
 if(speed.trim()){
  if(!' -'.includes(row[117])||!(+speed>0))return
  rule.kt=+speed
 }
 return rule
}
export function matchedBranches(source,text){
 const records=new Map(),result=new Map()
 for(const row of text.split('\n')){
  if(row.slice(0,6)!=='SUSAP '||!'DE'.includes(row[12]))continue
  const dep=row[12]==='D',id=(dep?'D':'S')+row.slice(6,10)
  if(!source.has(id))continue
  const k=id+'/'+row.slice(13,19).trim()
  if(!records.has(k))records.set(k,new Map())
  const parts=records.get(k),key=row[19]+row.slice(20,25).trim()
  if(!parts.has(key))parts.set(key,[])
  parts.get(key).push(row)
 }
 for(const [id,paths] of source){
  const dep=id[0]==='D',out=[]
  for(const p of paths){
   const code=p.code.split('.')[dep?0:1]
   const parts=records.get(id+'/'+code)
   if(!parts)continue
   for(const family of ['123','456']){
    const common=parts.get(family[1])||parts.get(family[1]+'ALL')||[]
    const branches=[...parts].filter(([k])=>k[0]===family[dep?0:2])
    if(!branches.length&&parts.has(family[1]+'ALL'))branches.push([' ALL',[]])
    for(const [part,branch] of branches){
     const runway=part.slice(1)
     if(!/^(ALL|RW\d\d[BLRC]?)$/.test(runway))continue
     const fixes=[],rows=dep?[...branch,...common]:[...common,...branch]
     let ok=true,climb
     for(const [i,row] of rows.entries()){
      const name=row.slice(29,34).trim(),leg=row.slice(47,49),limit=restriction(row)
      if(!limit||row[38]!=='0'){ok=false;break}
      if(i===0&&dep&&!name&&leg==='VA'&&limit.min&&!limit.max&&!limit.kt){climb=limit.min;continue}
      if(i===0&&dep&&!name&&leg==='VI'&&!Object.keys(limit).length)continue
      if(i===rows.length-1&&!dep&&leg==='FM'&&name===fixes.at(-1)?.name&&!Object.keys(limit).length)continue
      if(!name||!['TF','IF','DF','CF'].includes(leg)){ok=false;break}
      const prev=fixes.at(-1)
      if(prev?.name===name&&leg==='IF'){
       if(Object.keys(limit).some(k=>prev.limit[k]!=null&&prev.limit[k]!==limit[k])){ok=false;break}
       Object.assign(prev.limit,limit)
      }else fixes.push({name,limit})
     }
     if(!ok||fixes.length!==p.fixes.length||fixes.some((f,i)=>f.name!==p.fixes[i].name))continue
     out.push({...p,runway,climb,fixes:p.fixes.map((f,i)=>({...f,limit:fixes[i].limit}))})
    }
   }
  }
  if(out.length)result.set(id,out)
 }
 return result
}
export function applies(branch,name){
 return branch==='ALL'||branch==='RW'+name||branch==='RW'+name.slice(0,2)+'B'&&/^[0-9]{2}[LR]$/.test(name)
}

// Use the closest sample within the fly-by, with a bounded miss distance.
// Keep endpoints fixed. Project the vertical profile into the intersection
// of reachable altitude bands, then validate again after any speed change.
export function restrictions(g){
 const limits=[]
 for(const [i,{p,at}] of g.fixes.entries()){
  if(!p.limit)continue
  let nearest=at,best=Infinity
  for(let j=(g.fixes[i-1]?.at??0)+1;j<=at;j++){
   const d=distance(g.line[j],p)
   if(d<best){nearest=j;best=d}
  }
  if(best>1.5)return
  limits.push({at:nearest,fix:p.name,...p.limit})
  if(p.limit.kt)g.line[nearest].limit=Math.min(g.line[nearest].limit??Infinity,p.limit.kt-2)
 }
 return limits
}
export function fit(path,limits,d){
 const lo=path.map(()=>0),hi=path.map(()=>d.ceiling)
 for(const at of [0,path.length-1])lo[at]=hi[at]=path[at][3]
 for(const {at,min,max} of limits){
  lo[at]=Math.max(lo[at],min??0);hi[at]=Math.min(hi[at],max??Infinity)
 }
 for(let i=path.length-2;i>=0;i--){
  const dt=path[i+1][0]-path[i][0]
  lo[i]=Math.max(lo[i],lo[i+1]-Math.floor(dt*d.up))
  hi[i]=Math.min(hi[i],hi[i+1]+Math.floor(dt*d.down))
 }
 for(let i=0;i<path.length;i++){
  if(i){
   const prev=path[i-1],dt=path[i][0]-prev[0]
   lo[i]=Math.max(lo[i],prev[3]-Math.floor(dt*d.down))
   hi[i]=Math.min(hi[i],prev[3]+Math.floor(dt*d.up))
  }
  if(lo[i]>hi[i])return false
  path[i][3]=Math.max(lo[i],Math.min(hi[i],path[i][3]))
 }
 return true
}
export function checkedLimits(air,limits,frames){
 const checks=[]
 for(const {at,fix,min,max,kt} of limits){
  const [t,lat,lon,alt,gs,h]=air[at]
  if(alt<min||alt>max)return
  let tas
  if(kt){
   const [u,v]=gfs(frames,{lat,lon,alt},1794528000+t),a=h*Math.PI/180
   tas=Math.hypot(gs*Math.sin(a)-u,gs*Math.cos(a)-v)
   if(!(tas<=kt))return
  }
  checks.push({t,fix,min,max,kt,tas:tas==null?undefined:+tas.toFixed(2)})
 }
 return checks
}
