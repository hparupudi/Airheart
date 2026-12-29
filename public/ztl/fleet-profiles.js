// Local changes to a modeled airborne segment only. The airport schedule,
// spatial route, entry/exit state and every vertex outside the window are fixed.
export const steps=[-1000,1000,-2000,2000,-3000,3000,-4000,4000]
export const retimings=[-15,15,-30,30,-45,45]

export function localProfile(path,e,option){
 const {stepFt,retimeSec}=option
 const vertical=stepFt!=null
 if(vertical?!steps.includes(stepFt)||retimeSec!=null:!retimings.includes(retimeSec))return
 const from=e.start??e.t,to=e.end??e.t
 if(!Number.isFinite(from)||!Number.isFinite(to)||from>to)return
 // Keep a shoulder for the planning buffer on either side of the target.
 // Clip ramps at the endpoints, never the original path itself.
 const amount=vertical?stepFt:retimeSec
 const ramp=vertical?Math.abs(amount)/20:Math.abs(amount)*16
 const start=Math.max(path[0][0],from-50-ramp),end=Math.min(path.at(-1)[0],to+50+ramp)
 if(start>=from||end<=to)return
 let peak=0
 const rows=[]
 for(const p of path){
  const t=p[0]
  if(t<=start||t>=end){rows.push(p);continue}
  if(p[3]<10000||p[3]>41000)return
  const u=Math.min(1,(t-start)/ramp,(end-t)/ramp)
  const q=p.slice()
  if(vertical){
   const dz=Math.round(amount*u)
   q[3]+=dz
   if(q[3]<10000||q[3]>41000)return
   peak=Math.max(peak,Math.abs(dz))
  }else{
   // Smooth time warp at constant geometry. Derivative gives the speed
   // correction, with a maximum time stretch of pi / 32 in either direction.
   const direction=t-start<end-t?1:-1
   q[0]+=amount*(1-Math.cos(Math.PI*u))/2
   q[4]/=1+direction*amount*Math.PI*Math.sin(Math.PI*u)/(2*ramp)
   peak=Math.max(peak,Math.abs(q[0]-t))
  }
  rows.push(q)
 }
 // Don't present a truncated or duplicate maneuver as the requested amount.
 if(peak<Math.abs(amount)-1e-6)return
 return rows
}
