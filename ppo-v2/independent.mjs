// Restore archived pre-optimizer paths, with the same eligibility mask as the Center study.
// The initial pack stores path vertices but not airway flags. Recover those from the original
// route generator and graph. Accept a reconstruction only if every packed point matches.
import {packed,root,digest} from './world.mjs'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
export async function restoreIndependent(world,graphFile){
 const {network,demand,route,guide}=await import(new URL('scripts/fleet-route.js',root))
 const bytes=readFileSync(graphFile)
 const graph=JSON.parse(gunzipSync(bytes))
 assert.equal(graph.version,'nasr-graph-2')
 assert.equal(graph.provenance.cycle,'2026-10-29')
 const {ring,airports,flights}=world,net=network(graph,ring)
 const nav=JSON.parse(readFileSync(new URL('public/data/nasr.json',root)))
 const initial=new Map(packed('initial').paths)
 let unlocked=0,terminalLocked=0
 for(const f of flights){
  const path=initial.get(f.id)??f.fleet.path??f.real
  f.sim=path
  if(f.terminal)terminalLocked++
  if(!f.demand)continue
  unlocked++
  const d=demand(f,f.coverage,airports,nav)
  assert(d,'Missing route demand for '+f.id)
  let matched
  for(const side of [0,1,-1]){
   const g=guide(route(d,net,side),d,ring)
   if(g&&g.line.length===path.length&&g.line.every((p,i)=>
      +p.lat.toFixed(6)===path[i][1]&&+p.lon.toFixed(6)===path[i][2])){
    matched=g
    break
   }
  }
  assert(matched,'No exact independent route match for '+f.id)
  const {fixes}=matched
  f.route=fixes.map(({s,p,at},i)=>{
   const e=p.link
   const linked=e&&path.slice(fixes[i-1].at,at+1).every(r=>r[3]>=e.low&&r[3]<=e.high)
   return [+s.toFixed(2),p.name,p.lat,p.lon,linked?e.name:'DCT']
  })
  f.fleet={...f.fleet,path,route:f.route,delay:0,level:0,speed:1}
 }
 return {graph:digest(bytes),unlocked,terminalLocked,fixed:flights.length-terminalLocked-unlocked}
}
