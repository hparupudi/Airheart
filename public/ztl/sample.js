// [UTC seconds, latitude, longitude, barometric feet or null on surface, knots, track]
export function sample(rows,t) {
 if(!rows.length||t<rows[0][0]||t>rows.at(-1)[0])return
 let a=0,b=rows.length-1
 while(b-a>1){const m=(a+b)>>1;if(rows[m][0]<=t)a=m;else b=m}
 const x=rows[a],y=rows[b],r=(t-x[0])/(y[0]-x[0]||1)
 const lerp=i=>x[i]+r*(y[i]-x[i])
 return [t,lerp(1),lerp(2),x[3]==null||y[3]==null?(r<.5?x[3]:y[3]):lerp(3),lerp(4),(360+x[5]+r*((y[5]-x[5]+540)%360-180))%360]
}
export const pos=p=>({lat:p[1],lon:p[2],alt:p[3]})
export const clock=t=>new Date(Math.floor(t)*1000).toISOString().slice(11,19)

// Drawing only. The verifier and metrics continue to use the unmodified samples.
// PCHIP limits each tangent to the adjacent slopes. Stops stay put and coordinates
// cannot overshoot the endpoints even when reports are unevenly spaced.
function slope(a,b,i){
 const delta=b[i]-a[i]
 return (i===5?(delta+540)%360-180:delta)/(b[0]-a[0])
}
function tangent(a,b,c,i){
 const left=slope(a,b,i),right=slope(b,c,i)
 if(left*right<=0)return 0
 const h=b[0]-a[0],k=c[0]-b[0]
 return 3*(h+k)/((2*k+h)/left+(k+2*h)/right)
}
const spans=new WeakMap()
export function displaySample(rows,t){
 if(!rows.length||t<rows[0][0]||t>rows.at(-1)[0])return
 if(rows.length===1)return rows[0]
 let span=spans.get(rows)
 if(!span||t<span.a[0]||t>=span.b[0]){
  let lo=0,hi=rows.length-1
  while(hi-lo>1){const i=(lo+hi)>>1;if(rows[i][0]<=t)lo=i;else hi=i}
  const a=rows[lo],b=rows[hi],h=b[0]-a[0],start=[],end=[],delta=[]
  for(const i of [1,2,5]){
   const d=delta[i]=h*slope(a,b,i)
   start[i]=lo?h*tangent(rows[lo-1],a,b,i):d
   end[i]=rows[hi+1]?h*tangent(a,b,rows[hi+1],i):d
  }
  span={a,b,h,start,end,delta};spans.set(rows,span)
 }
 const {a,b,h,start,end,delta}=span,x=(t-a[0])/h,y=1-x
 if(x===0||x===1)return x?b:a
 const curve=i=>a[i]+x*(delta[i]+y*((start[i]-delta[i])*y+(delta[i]-end[i])*x))
 const z=a[3]==null||b[3]==null?(x<.5?a[3]:b[3]):y*a[3]+x*b[3]
 return [t,curve(1),curve(2),z,y*a[4]+x*b[4],(curve(5)+360)%360]
}
