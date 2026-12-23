import {minima} from './ztl/separation.js'
// Research point-mass model. Degrees true, knots, feet MSL, nautical miles, seconds, kg.
const D=Math.PI/180,R=3440.065
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
export const norm=x=>(x%360+360)%360
const delta=x=>norm(x+180)-180
export function distance(a,b){
  const h=Math.sin((b.lat-a.lat)*D/2)**2+Math.cos(a.lat*D)*Math.cos(b.lat*D)*Math.sin((b.lon-a.lon)*D/2)**2
  return 2*R*Math.asin(Math.sqrt(Math.min(1,h)))
}
export function course(a,b){
  const d=(b.lon-a.lon)*D,x=a.lat*D,y=b.lat*D
  return norm(Math.atan2(Math.sin(d)*Math.cos(y),Math.cos(x)*Math.sin(y)-Math.sin(x)*Math.cos(y)*Math.cos(d))/D)
}
export function move(a,heading,nm){
  const x=a.lat*D,h=heading*D,r=nm/R
  const y=Math.asin(Math.sin(x)*Math.cos(r)+Math.cos(x)*Math.sin(r)*Math.cos(h))
  return {lat:y/D,lon:delta(a.lon+Math.atan2(Math.sin(h)*Math.sin(r)*Math.cos(x),Math.cos(r)-Math.sin(x)*Math.sin(y))/D)}
}
export const point=p=>({lat:p[1],lon:p[2]})
export function inside(lat,lon,ring){
  let within=false
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [x,y]=ring[i],[u,v]=ring[j]
    if((y>lat)!=(v>lat)&&lon<(u-x)*(lat-y)/(v-y)+x)within=!within
  }
  return within
}
export function fuelRate(model,mass,alt,speed,vs){
  if(!model)return null
  let offsets=[0],weights=[1]
  const values=[mass,alt,speed,vs]
  for(let k=0;k<4;k++){
    const axis=model.axes[k],v=values[k],n=axis.length
    if(!Number.isFinite(v)||v<axis[0]||v>axis[n-1])return null
    let i=0
    while(i<n-2&&v>axis[i+1])i++
    const f=(v-axis[i])/(axis[i+1]-axis[i])
    for(let j=0,length=offsets.length;j<length;j++){
      offsets[j]=offsets[j]*n+i
      offsets.push(offsets[j]+1);weights.push(weights[j]*f);weights[j]*=1-f
    }
  }
  return offsets.reduce((sum,v,i)=>sum+model.flow[v]*weights[i],0)
}
export function gfs(frames,f,t){
  const x=(norm(f.lon)-178)/2,y=(74-f.lat)/2
  if(x<0||x>=62||y<0||y>=30||t<frames[0][0]||t>frames.at(-1)[0])return [0,0]
  const i=Math.floor(x),j=Math.floor(y),p=j*63+i,fx=x-i,fy=y-j
  const grid=a=>(a[p]*(1-fx)+a[p+1]*fx)*(1-fy)+(a[p+63]*(1-fx)+a[p+64]*fx)*fy
  function sample(levels){
    let prev=levels[0],h=grid(prev[0])
    for(const l of levels.slice(1)){
      const z=grid(l[0])
      if(z<=h)continue
      if(f.alt<=z){
        const w=clamp((f.alt-h)/(z-h),0,1)
        return [1,2].map(k=>grid(prev[k])*(1-w)+grid(l[k])*w)
      }
      prev=l;h=z
    }
    return [grid(prev[1]),grid(prev[2])]
  }
  let n=0
  while(n<frames.length-2&&frames[n+1][0]<t)n++
  const [a,A]=frames[n],[b,B]=frames[n+1],r=(t-a)/(b-a),u=sample(A),v=sample(B)
  return u.map((x,i)=>x*(1-r)+v[i]*r)
}
export function reportWind(reports,f,t){
  let best=1,wind=[0,0]
  for(const [lat,lon,alt,deg,kt,time] of reports){
    if(Math.abs(time-t)>7200||Math.abs(lat-f.lat)>3)continue
    const score=(distance(f,{lat,lon})/150)**2+((f.alt-alt)/7000)**2
    if(score<best){best=score;wind=[-kt*Math.sin(deg*D),-kt*Math.cos(deg*D)]}
  }
  return wind
}
// Use a common tangent at each fix, and preserve the great-circle course between turns.
// Split each bend at the actual fix instead of rounding off the corner and missing it.
export function smoothPath(path){
  const nodes=path.map(point)
  const turns=nodes.map((p,i)=>{
    if(!i||i===nodes.length-1)return null
    const prev=nodes[i-1],next=nodes[i+1]
    const inbound=norm(course(p,prev)+180),outbound=course(p,next)
    const angle=delta(outbound-inbound)
    if(Math.abs(angle)<.5)return null
    const speed=Math.max(path[i][4]||0,path[i+1][4]||0)||420
    const radius=(speed*.514444)**2/(9.81*Math.tan(25*D))/1852
    const cap=Math.max(2,radius*(5+Math.abs(angle)/20))
    const before=Math.min(distance(p,prev)*.48,cap),after=Math.min(distance(p,next)*.48,cap)
    const length=before+after,tangent=norm(inbound+angle*before/length)
    if(length<.005)return null
    return {p,inbound,outbound,tangent,before,after}
  })
  // Allocate unused room from adjacent straight segments to the sharper bend.
  turns.forEach((turn,i)=>{
    if(!turn)return
    const weight=Math.abs(delta(turn.outbound-turn.inbound))
    for(const [j,field] of [[i-1,'before'],[i+1,'after']]){
      const other=turns[j]
      const adjacent=other?Math.abs(delta(other.outbound-other.inbound)):0
      const share=weight/(weight+adjacent)
      turn[field]*=Math.min(1.85,share*2)
    }
    const {inbound,outbound,before,after}=turn
    turn.tangent=norm(inbound+delta(outbound-inbound)*before/(before+after))
  })
  function arc(turn,sign){
    const {p,inbound,outbound,tangent}=turn,length=sign===1?turn.after:turn.before
    const h=sign===1?outbound:inbound
    const a=delta(tangent-h)*D
    const list=[]
    // Local cubic Hermite from fix to tangent intercept. Aligned endpoint derivatives.
    for(let j=1;j<=32;j++){
      const t=j/32,w=t*(1-t)**2
      const east=t+w*(1.05*Math.cos(a)-1),north=w*1.05*Math.sin(a)
      list.push(move(p,h+Math.atan2(north,east)/D,sign*length*Math.hypot(east,north)))
    }
    return sign===1?list:list.reverse()
  }
  return nodes.map((p,i)=>[...(turns[i-1]?arc(turns[i-1],1):[]),...(turns[i]?arc(turns[i],-1):[]),p])
}

export function prepare(f,env,t){
  const model=env.models[f.type]
  const now=['START',f.lat,f.lon,f.alt,f.tas]
  f.past=smoothPath([...f.path.slice(0,f.k),now]).flat()
  f.guides=[...Array(f.k),...smoothPath([now,...f.path.slice(f.k)]).slice(1)]
  f.guide=0;f.trail=[];f.missedFixes=[]
  f.burn=f.prior||0;f.gap=!model;f.vs=0;f.arrived=null
  if(model&&!f.mass){f.mass=model.max*.83;f.dry=model.empty+(model.max-model.empty)*.4}
  f.wind=env.wind(f,t);f.update=t+45
  if(f.gs!=null&&f.heading!=null){
    const [u,v]=f.wind
    f.tas=Math.max(35,Math.hypot(f.gs*Math.sin(f.heading*D)-u,f.gs*Math.cos(f.heading*D)-v))
  }
  f.tas??=f.gs||420
  f.base=f.tas
  if(f.heading==null){
    const track=f.path[f.k]?course(f,point(f.path[f.k])):0
    const cross=f.wind[0]*Math.cos(track*D)-f.wind[1]*Math.sin(track*D)
    f.heading=norm(track-Math.asin(clamp(cross/f.tas,-.95,.95))/D)
    if(f.gs==null)f.gs=Math.sqrt(Math.max(0,f.tas**2-cross**2))+f.wind[0]*Math.sin(track*D)+f.wind[1]*Math.cos(track*D)
    f.track=track
  }
  f.gs??=f.tas;f.track??=f.heading
  if(f.initialTrack!=null){
    const h=f.initialTrack*D
    f.heading=norm(Math.atan2(f.gs*Math.sin(h)-f.wind[0],f.gs*Math.cos(h)-f.wind[1])/D)
    f.vs=f.vertical
  }
  f.flow=fuelRate(model,f.mass,f.alt,f.tas,0)
  return f
}
export function step(f,dt,t,env,predict=false){
  if(f.arrived||f.stationary)return
  if(t>=f.update){f.wind=env.wind(f,t);f.update=t+45}
  const [u,v]=f.wind
  let remaining=dt
  while(remaining>1e-6&&!f.arrived){
    const p=f.path[f.k],goal=p&&point(p),dist=p?distance(f,goal):Infinity
    const cmd=f.cmd?.until>t?f.cmd:null,vector=cmd?.kind==='heading'
    let desired=cmd?.kind==='speed'?cmd.value:p?.[4]||f.base
    if(vector)f.vectoring=true
    if(!vector&&f.vectoring){
      f.vectoring=false;f.guide=0;f.rejoin=goal&&dist>15&&Math.abs(delta(course(f,goal)-f.track))>90?f.k:null
      f.guides=[...f.guides.slice(0,f.k),...smoothPath([["REJOIN",f.lat,f.lon,f.alt,f.tas],...f.path.slice(f.k)]).slice(1)]
    }
    const guide=f.guides?.[f.k]
    if(goal&&!cmd&&dist<45&&f.k+1<f.path.length){
      const angle=Math.abs(delta(course(goal,point(f.path[f.k+1]))-course(f,goal)))
      if(angle>30)desired=Math.min(desired,Math.max(310,500-angle*2.2))
    }
    if(guide&&f.rejoin===f.k)f.guide=guide.length-1
    if(guide&&!vector){
      const look=Math.max(.03,f.gs*Math.min(remaining+1,4)/3600)
      while(f.guide<guide.length-1){
        const q=guide[f.guide],next=guide[f.guide+1]
        if(distance(f,q)>look&&Math.abs(delta(course(f,q)-course(q,next)))<100)break
        f.guide++
      }
    }
    const groundCourse=goal?course(f,guide?.[f.guide]||goal):f.initialTrack??f.heading
    const cross=u*Math.cos(groundCourse*D)-v*Math.sin(groundCourse*D)
    const target=vector?cmd.value:goal||f.initialTrack!=null?groundCourse-Math.asin(clamp(cross/f.tas,-.95,.95))/D:f.heading
    const rate=9.81*Math.tan(25*D)/(f.tas*.514444)/D
    const turn=delta(target-f.heading)
    // If a fix is physically unreachable on this pass, log the miss instead of orbiting.
    const capture=Math.max(.08,f.tas/3600/(rate*D)*1.15)
    if(goal&&!vector&&dist<capture&&Math.abs(delta(course(f,goal)-f.track))>100){
      if(!predict)f.missedFixes.push({name:p[0],distance:dist,time:t})
      if(++f.k===f.path.length){f.stationary=true;f.incomplete=true;f.gs=0;return}
      f.guide=0;continue
    }
    let s=goal&&dist<Math.max(12,capture*10)?Math.min(remaining,1):remaining
    const heading=norm(f.heading+clamp(turn,-rate*s,rate*s))
    const east=f.tas*Math.sin(heading*D)+u,north=f.tas*Math.cos(heading*D)+v
    const gs=Math.max(1,Math.hypot(east,north)),track=norm(Math.atan2(east,north)/D)
    const hit=goal&&!vector&&dist<=gs*s/3600+.015&&Math.abs(turn)<75
    if(hit)s=Math.min(s,dist*3600/gs)
    const targetAlt=cmd?.kind==='altitude'?cmd.value:p?.[3]??f.alt
    const horizon=cmd?.kind==='altitude'?Math.max(s,1):Math.max(s,dist*3600/gs,1)
    const vs=!goal&&f.level!=null&&cmd?.kind!=='altitude'?
      clamp((f.level-f.alt)*60/s,-Math.abs(f.vertical),Math.abs(f.vertical)):
      clamp((targetAlt-f.alt)*60/horizon,-1800,1800)
    if(!predict){
      const flow=fuelRate(env.models[f.type],f.mass,f.alt,f.tas,vs)
      f.flow=flow
      if(flow==null)f.gap=true
      else{
        const consumed=Math.min(flow*s,Math.max(0,f.mass-f.dry))
        f.burn+=consumed;f.mass-=consumed
        if(consumed<flow*s){f.gap=true;f.exhausted=true;f.flow=null}
      }
    }
    f.vs=vs;f.alt+=vs*s/60;f.heading=heading;f.gs=gs;f.track=track
    f.tas+=clamp(desired-f.tas,-s*.8,s*.8)
    Object.assign(f,hit?goal:move(f,track,gs*s/3600))
    if(!predict&&(!f.trail.length||hit||t+dt-remaining+s-f.trail.at(-1)[2]>=3)){
      f.trail.push([f.lat,f.lon,t+dt-remaining+s])
    }
    if(hit)f.guide=0
    if(hit&&++f.k>=f.path.length){
      if(f.incomplete||Math.abs(f.alt-targetAlt)>350||Math.abs(f.alt-p[3])>350){f.stationary=true;f.incomplete=true;f.gs=0;f.flow=0}
      else{f.arrived=t+dt-remaining+s;f.gs=0;f.flow=0}
    }
    remaining-=s
  }
}
export function center(f,nav){
  const region=f.lon<-110?'West':f.lon<-96?(f.lat>37?'Mountain':'Southwest'):f.lat<36?'Southeast':f.lon<-82?'Midwest':'Northeast'
  let id=Object.keys(nav.centers).find(k=>inside(f.lon,f.lat,nav.centers[k]))||'US'
  const end=f.path.at(-1)
  const nm=end?distance(f,point(end)):Infinity
  let type='ARTCC'
  if(f.facility)type=f.facility
  else if(nm<7&&f.alt-(end?.[3]||0)<3000)type='Tower'
  else if(nm<45&&f.alt-(end?.[3]||0)<15000)type='TRACON'
  if(type!=='ARTCC')id=f.dest||id
  return {region,type,id}
}
export function incursions(f,zones){
  return zones.filter(z=>(!z.bounds||(f.lat>=z.bounds[0]&&f.lat<=z.bounds[1]&&f.lon>=z.bounds[2]&&f.lon<=z.bounds[3]))&&f.alt>=z.floor&&f.alt<=z.top&&
    (z.radius?distance(f,z)<z.radius:inside(f.lat,f.lon,z.rings[0])&&!z.rings.slice(1).some(r=>inside(f.lat,f.lon,r))))
}
export function snapshot(f){return {lat:f.lat,lon:f.lon,alt:f.alt,arrived:f.arrived}}
const stepSec=10
export function forecast(f,t,env,cmd=f.cmd){
  const copy={...f,cmd},result=[snapshot(copy)]
  for(let i=0;i<48&&!copy.arrived&&!copy.stationary;i++){
    step(copy,stepSec,t+i*stepSec,env,true)
    result.push(snapshot(copy))
  }
  let low=Infinity,high=-Infinity,south=90,north=-90,west=180,east=-180
  for(const p of result){
    low=Math.min(low,p.alt);high=Math.max(high,p.alt)
    south=Math.min(south,p.lat);north=Math.max(north,p.lat)
    west=Math.min(west,p.lon);east=Math.max(east,p.lon)
  }
  result.box={low,high,south,north,west,east}
  return result
}
// Minimize lateral range only during the portion of each segment with overlapping altitude.
export function conflict(a,b){
  const A=a.box,B=b.box
  if(A&&B){
    const gap=minima(A.high,B.high).v
    if(A.low-B.high>=gap||B.low-A.high>=gap||A.south-B.north>.18||B.south-A.north>.18)return null
    const lonGap=Math.max(A.west-B.east,B.west-A.east)
    if(lonGap>.8&&lonGap<180&&Math.max(Math.abs(A.south),Math.abs(A.north))<77)return null
  }
  let best=null
  for(let i=0;i<Math.min(a.length,b.length)-1;i++){
    const x=a[i],y=b[i],q=a[i+1],r=b[i+1]
    if(Math.abs(x.lat-y.lat)>.35)continue
    const {h,v:limit}=minima(Math.max(x.alt,q.alt),Math.max(y.alt,r.alt))
    const z=x.alt-y.alt,dz=q.alt-r.alt-z
    if(!dz&&Math.abs(z)>=limit)continue
    let lo=0,hi=1
    if(dz){
      const u=(-limit-z)/dz,v=(limit-z)/dz
      lo=Math.max(0,Math.min(u,v));hi=Math.min(1,Math.max(u,v))
      if(hi<=lo)continue
    }
    const scale=Math.cos(x.lat*D)*60
    const X=delta(x.lon-y.lon)*scale,Y=(x.lat-y.lat)*60
    const dx=delta(q.lon-r.lon)*scale-X,dy=(q.lat-r.lat)*60-Y
    const f=clamp(-(X*dx+Y*dy)/(dx*dx+dy*dy||1),lo,hi)
    const nm=Math.hypot(X+dx*f,Y+dy*f)
    if(nm<h&&(!best||best.nm>nm))best={nm,vertical:Math.abs(z+dz*f),seconds:(i+f)*stepSec}
  }
  return best
}
export const actionText=a=>!a?'No tested maneuver cleared this encounter.':a.kind==='altitude'?
  (a.up?'Climb':'Descend')+' and maintain '+(a.value>=18000?'FL'+a.value/100:a.value.toLocaleString('en-US')+' ft')+'.':
  a.kind==='heading'?'Turn '+(a.up?'right':'left')+' heading '+String(a.value).padStart(3,'0')+'°.':
  (a.up?'Increase':'Reduce')+' speed to '+a.value+' kt TAS.'
function options(f,t){
  const list=[]
  for(const d of [2000,-2000]){
    const v=Math.round((f.alt+d)/1000)*1000
    if(v>=5000&&v<=41000&&f.facility!=='Tower')list.push({kind:'altitude',value:v,up:d>0})
  }
  for(const d of [30,-30,55,-55])list.push({kind:'heading',value:Math.round(norm(f.heading+d))%360,up:d>0})
  for(const d of [-60,45,-90]){
    const v=Math.round((f.tas+d)/5)*5
    if(v>=145&&v<=510)list.push({kind:'speed',value:v,up:d>0})
  }
  return list.map(a=>({...a,until:t+480}))
}
export function scan(flights,t,env){
  const active=flights.filter(f=>!f.arrived&&!f.stationary)
  const paths=new Map(active.map(f=>[f,forecast(f,t,env)]))
  const nearby=new Map(active.map(f=>[f,[]])),pairs=[]
  const sorted=active.slice().sort((a,b)=>a.lat-b.lat)
  const range=Math.max(210,...active.map(f=>Math.max(f.gs,f.tas)*.32+60))
  for(let i=0;i<sorted.length;i++){
    const a=sorted[i]
    for(let j=i+1;j<sorted.length;j++){
      const b=sorted[j]
      if((b.lat-a.lat)*60>range)break
      if(distance(a,b)>range)continue
      nearby.get(a).push(b);nearby.get(b).push(a)
      const c=conflict(paths.get(a),paths.get(b))
      if(c)pairs.push({a,b,...c})
    }
  }
  for(const p of pairs){
    if(p.b.priority&&!p.a.priority)[p.a,p.b]=[p.b,p.a]
    p.key=[p.a.id,p.b.id].sort().join('|')
    p.center=center(p.a,env.nav)
    p.choices=options(p.a,t).filter(o=>{
      const trial=forecast(p.a,t,env,o)
      return !nearby.get(p.a).some(b=>conflict(trial,paths.get(b)))&&
        !trial.some(s=>incursions(s,env.zones).length)
    })
    const preferred=p.a.preference||(p.center.type==='ARTCC'?'altitude':'heading')
    p.choices.sort((a,b)=>(b.kind===preferred)-(a.kind===preferred))
  }
  return pairs.sort((a,b)=>a.seconds-b.seconds)
}
export function evaluate(flights,t){
  let total=0,onTime=0,arrived=0,burn=0,covered=0
  for(const f of flights){
    if(!f.gap)covered++
    burn+=f.burn
    if(f.arrived){arrived++
      if(f.target){total++;if(f.arrived-f.target<=900)onTime++}
    }
  }
  return {arrived,total,onTime,burn,covered}
}
