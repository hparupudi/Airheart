// Offline pacing estimate. Simulate serial processing of every remaining
// case at p95 latency, including local checks, context, and verification.
import {saved,queue,loadWorld} from '../dispatch.js'
import {defaultSpeed,earliest} from '../public/ztl/pace.js'
const rows=saved().map(e=>e.audit)
const expanded=rows.filter(a=>a.version===4)
const revision=Math.max(0,...expanded.map(a=>a.context?.revision||0))
const timed=revision?expanded.filter(a=>a.context?.revision===revision):expanded.length?expanded:rows
const times=timed.filter(a=>a.model&&a.totalMs>0).map(a=>a.totalMs).sort((a,b)=>a-b)
if(!times.length){
 console.log('No timed model results on this Mac yet.')
 process.exit(0)
}
const p95=times[Math.ceil(times.length*.95)-1]/1000
const {flights}=loadWorld()
const deadlines=queue.map(e=>earliest(e,flights))
const lead=Math.min(40,queue.length)
const pollSec=1.2
const limit=Math.min(...deadlines.slice(lead).map((t,i)=>t/((i+1)*p95+pollSec)))
const minLead=Math.max(0,...deadlines.map((t,i)=>i+1-Math.max(0,Math.floor((t/defaultSpeed-pollSec)/p95))))
const round=n=>Number(n.toFixed(2))
console.log(JSON.stringify({
 controller:expanded.length?'expanded':'earlier',contextRevision:revision,modelResults:times.length,verifiedModelChanges:timed.filter(a=>a.model&&a.ok).length,
 meanSec:round(times.reduce((s,t)=>s+t,0)/times.length/1000),p95Sec:p95,maxSec:times.at(-1)/1000,
 candidates:queue.length,busiestFiveMinutes:Math.max(...queue.map(e=>queue.filter(q=>q.t>=e.t&&q.t<e.t+300).length)),
 assumedPreparedCases:lead,estimatedCeiling:round(limit),defaultSpeed,estimatedMinPreparedCases:minLead
},null,2))
