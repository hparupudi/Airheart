import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {stagePath,studyRun} from '../public/ztl/center-replay.js'
import {matchEpisodes,worsened} from '../public/ztl/conflict-delta.js'
import {loadSchedule} from './artcc-world.js'
export {measure} from './artcc-world.js'

export function loadReplay(profileFile){
 const profiles=JSON.parse(readFileSync(profileFile))
 const bytes=name=>readFileSync(new URL('../public/ztl/'+name+'.json',import.meta.url))
 assert.equal(createHash('sha256').update(bytes('region')).digest('hex'),profiles.regionSHA256)
 const read=k=>JSON.parse(gunzipSync(bytes('center-'+k)))
 const world=loadSchedule()
 const {study}=studyRun(world,read('initial'),read('standardized'),'standardized')
 const initial=()=>{for(const f of world.flights)f.sim=stagePath(study,f,'initial')}
 const scheduled=()=>{for(const f of world.flights){
  f.sim=f.terminal?.path||f.fleet.path||f.real
  f.plan=f.fleet
  f.demand=null
 }}
 return {world,profiles,initial,scheduled}
}
export const scopes=['artcc','high']
export const counts=scan=>Object.fromEntries(scopes.map(s=>[s,scan[s].length]))
export function delta(a,b){
 const match=matchEpisodes(a)
 let kept=0,worse=0
 for(const e of b){
  const prev=match(e)
  if(prev){kept++;if(worsened(prev,e))worse++}
 }
 return {before:a.length,after:b.length,removed:a.length-kept,new:b.length-kept,worsened:worse,net:a.length-b.length,percent:+(100*(a.length-b.length)/a.length).toFixed(3)}
}
export const compare=(a,b)=>Object.fromEntries(scopes.map(s=>[s,delta(a[s],b[s])]))
