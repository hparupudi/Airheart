import {current} from './authority.js'
// Simulator inputs only. A missing prerequisite produces an explicit review
// reason. A clean record only permits further research checks.
export function prerequisites(f,t){
 const issues=[]
 if(f.weather&&(!current(f.weather,t)||!f.weather.source))issues.push('Stale weather')
 if(f.request?.status==='pending'&&f.request.remindAt<=t)issues.push('Request reminder')
 if(f.urgent&&f.urgent.due<t&&!f.urgent.responded)issues.push('Urgent response overdue')
 if(f.reportDue<t&&!f.reportReceived)issues.push('Report overdue')
 if(f.release&&(!current(f.release,t)||f.release.cancelled))issues.push('Invalid release')
 if(f.hold&&(!f.hold.fix||!f.hold.legs?.length||!f.hold.limit||!Number.isFinite(f.hold.expectFurther)))issues.push('Incomplete hold')
 if(f.approach&&(!f.approach.authorized||!f.approach.intercept||!f.approach.missed))issues.push('Unverified approach')
 if(f.speed&&(!Number.isFinite(f.speed.kt)||f.speed.reference!=='IAS'||!current(f.speed,t)))issues.push('Unknown speed reference')
 if(f.pressureRequired&&(!current(f.pressure,t)||!f.pressure.source||!Number.isFinite(f.pressure.hPa)))issues.push('Unknown pressure')
 if(f.beacon?.discrepancy||f.beacon?.failed)issues.push('Beacon review')
 if(f.formation)issues.push('Formation review')
 if(f.annotation&&(!f.annotation.origin||!current(f.annotation,t)))issues.push('Stale annotation')
 if(f.deviation){
  const {volumes,coordinated}=f.deviation
  if(!Array.isArray(volumes)||volumes.some(v=>v.status!=='released'&&
   (!Number.isFinite(v.from)||!Number.isFinite(v.until)||v.from>=v.until||!v.id||v.from<=t+120&&v.until>t&&
   (v.status!=='active'&&v.status!=='scheduled'||!coordinated?.includes(v.id)))))issues.push('Special activity coordination')
 }
 if(f.route){
  for(const key of f.route){
   const matches=f.aids?.filter(a=>a.key===key&&current(a,t))||[]
   if(matches.length!==1||matches[0].status!=='available'||!matches[0].coverage)issues.push('Ambiguous or unavailable aid '+key)
  }
 }
 return issues
}
export function distanceNM(field){
 if(field?.unit!=='NM'||!Number.isFinite(field.value)||field.value<0)throw new RangeError('Distance must be in NM')
 return field.value
}
