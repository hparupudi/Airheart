// ADS-B track is a direction of travel, not a reliable nose heading at rest.
// Test displacement from a fixed anchor, never just consecutive samples:
// a slow taxi can consist entirely of individual steps below the noise floor.
export function within(a,b,metres){
 const dy=(a[1]-b[1])*111195
 if(Math.abs(dy)>metres)return false
 const dx=(a[2]-b[2])*111195*Math.cos(a[1]*Math.PI/180)
 return dx*dx+dy*dy<=metres*metres
}
export function stationaryPath(real){
 if(real.length<3||real.at(-1)[0]-real[0][0]<20)return
 const first=real[0]
 let low=Infinity,high=-Infinity,ground=false
 for(const p of real){
  if(p[4]>3||!within(first,p,12))return
  if(p[3]==null)ground=true
  else{low=Math.min(low,p[3]);high=Math.max(high,p[3])}
 }
 if(high-low>100)return
 // Retain the observed duration. Do not invent an air leg or a runway operation.
 return real.map(p=>[p[0],first[1],first[2],ground?null:p[3],0,first[5]])
}

// Upgrade the packaged replay without renumbering segments or saved decisions.
export function restoreStops(world){
 const {flights,stats,counts,log}=world
 const stopped=new Set()
 for(const f of flights){
  if(f.stationary)continue
  const path=stationaryPath(f.real)
  if(!path)continue
  const prior=f.sim
  f.stationary=true;stopped.add(f.id)
  f.sim=path;f.times[3]=path.at(-1)[0]
  const elapsed=Math.round(f.times[3]-f.times[2])
  const surface=path[0][3]==null?elapsed:0
  if(stats){
   if(prior[0][3]==null&&prior.some(p=>p[3]!=null))stats.sim.depart--
   if(prior.at(-1)[3]==null&&prior.some(p=>p[3]!=null))stats.sim.landing--
   stats.sim.hours+=(elapsed-f.simStats[1])/3600
   stats.sim.surface+=(surface-f.simStats[2])/60
   stats.sim.miles-=f.simStats[0]
   if(f.simStats[3]!=null){stats.sim.modeled--;stats.sim.kg-=f.simStats[3]}
   if(f.wait)counts.holds--
  }
  delete f.wait
  f.simStats=[0,elapsed,surface,null]
 }
 if(stopped.size){
  for(let i=log.length-1;i>=0;i--)if(stopped.has(log[i][1]))log.splice(i,1)
  if(stats)for(const k of ['hours','surface','miles'])stats.sim[k]=Math.round(stats.sim[k])
 }
 return stopped.size
}

// A drawing-only copy for repeated positions and short standstill clusters.
// Retain raw samples for the verifier, comparison and archived ADS-B data.
const smooth=new WeakMap(),recorded=new WeakMap()
export function displayPath(rows,keepPositions=false){
 const displayPaths=keepPositions?recorded:smooth
 if(displayPaths.has(rows))return displayPaths.get(rows)
 let out=rows
 for(let i=0;i<rows.length-1;i++){
  const a=rows[i]
  let j=i
  while(j+1<rows.length&&within(a,rows[j+1],6))j++
  if(j===i)continue
  if(out===rows)out=rows.slice()
  const duration=rows[j][0]-a[0]
  const stopped=within(a,rows[j],.1)||duration>=3&&within(a,rows[j],duration*.5)
  const bearing=a[5]
  for(let k=i;k<=j;k++){
   const p=rows[k]
   out[k]=keepPositions?[...p.slice(0,5),bearing]:[p[0],stopped?a[1]:p[1],stopped?a[2]:p[2],p[3],stopped?0:p[4],bearing]
  }
  i=j
 }
 // A cluster may end next to another cluster. Never swivel between
 // neighboring anchors or turn through a large angle in a few metres.
 for(let i=1;i<out.length;i++){
  const a=out[i-1],b=out[i]
  if(!within(a,b,20)||a[5]===b[5])continue
  const metres=111195*Math.hypot(a[1]-b[1],(a[2]-b[2])*Math.cos(a[1]*Math.PI/180))
  const limit=metres<.1?0:metres*4
  const turn=(b[5]-a[5]+540)%360-180
  if(Math.abs(turn)<=limit)continue
  if(out===rows)out=rows.slice()
  out[i]=b.slice()
  out[i][5]=(360+a[5]+Math.sign(turn)*limit)%360
 }
 displayPaths.set(rows,out)
 return out
}

// Orient the map symbol along its displayed motion. Reported track can be
// missing (encoded as zero) or point along the previous leg during a turn.
// Use a centered window so a seek and normal playback draw the same pose.
export function mapBearing(rows,r,sample){
 if(r[3]==null||r[4]<5)return r[5]
 const a=sample(rows,Math.max(rows[0][0],r[0]-2))
 const b=sample(rows,Math.min(rows.at(-1)[0],r[0]+2))
 if(a[3]==null||b[3]==null||within(a,b,10))return r[5]
 const east=(b[2]-a[2])*Math.cos(r[1]*Math.PI/180)
 return (Math.atan2(east,b[1]-a[1])*180/Math.PI+360)%360
}
