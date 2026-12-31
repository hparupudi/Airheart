// All traffic, policies, packets and verification come from the installed Airheart checkout.
import fs from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
export const root=process.env.AIRHEART_ROOT?pathToFileURL(resolve(process.env.AIRHEART_ROOT)+'/'):new URL('../',import.meta.url)
const moduleAt=name=>import(new URL(name,root))
export const {loadSchedule,measure}=await moduleAt('scripts/artcc-world.js')
export const {reservations,fleetScan}=await moduleAt('scripts/fleet-optimize.js')
export const {centerPolicy}=await moduleAt('public/ztl/center-policy.js')
export const {centerResults}=await moduleAt('public/ztl/center-results.js')
export const {identity,verify,noHarm,candidate}=await moduleAt('public/ztl/fleet-review.js')
export const {packet,groundedPacket}=await moduleAt('scripts/fleet-packet.js')
export const {requestBody,digest}=await moduleAt('scripts/luna-budget.js')
export const {matchEpisodes,worsened}=await moduleAt('public/ztl/conflict-delta.js')
export function packed(key){
 const bytes=fs.readFileSync(new URL('public/ztl/center-'+key+'.json',root))
 assert.equal(digest(bytes),centerResults.files['center-'+key])
 const data=JSON.parse(gunzipSync(bytes))
 assert.equal(data.schedule,centerResults.schedule)
 return data
}
export const modes=['standardized','context']
export const counts=s=>({high:s.high.length,artcc:s.artcc.length})
export function setup(key){
 assert(modes.includes(key))
 const world=loadSchedule()
 assert.equal(world.fleet.terminal.hash,centerResults.schedule)
 world.separationPolicy=centerPolicy(world,undefined,key)
 return world
}
export async function scan(world){
 const {flights,airports,separationPolicy:policy}=world
 const before=await measure(world),base={}
 for(const floor of [0,10000])base[floor]=(await fleetScan(flights,'sim',airports,floor||-Infinity,policy)).events
 const prior=flights.map(()=>[]),index=reservations(airports,policy)
 index.indexed=true
 for(const f of flights)index.commit(f,f.sim)
 for(const e of base[0])for(const id of e.ids)prior[id].push(e)
 const overlap=(a,b)=>a.ids[0]===b.ids[0]&&a.ids[1]===b.ids[1]&&a.start<b.end&&b.start<a.end
 const tasks=[]
 for(const e of base[0]){
  if(!e.ids.some(id=>flights[id].demand))continue
  const center=before.artcc.some(p=>overlap(e,p)),high=before.high.some(p=>overlap(e,p))
  if(center||high)tasks.push({e,center,high})
 }
 function itemFor({e,center}){
  const item=packet(e,flights,airports,index,prior)
  if(!item.menu.length)return
  return center?groundedPacket(item,e,flights,airports):item
 }
 return {base,before,index,tasks,itemFor}
}
// Same case representation as Luna's request body. Deduplicate excerpts outside the observations.
export function wire(item,library){
 const input=JSON.parse(JSON.parse(requestBody([item])).input)
 Object.assign(library,input.library)
 return input.c0
}
