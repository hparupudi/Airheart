import {createHash} from 'node:crypto'
import fs from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {applyFleet,metrics} from '../public/ztl/fleet-view.js'
import {restoreStops} from '../public/ztl/motion.js'
import {enrich} from '../public/ztl/benchmark.js'
import {fleetScan,reservations} from './fleet-optimize.js'
import {applyTerminal} from '../public/ztl/terminal-view.js'

const file=name=>new URL('../public/ztl/'+name+'.json',import.meta.url)
const read=name=>JSON.parse(gunzipSync(fs.readFileSync(file(name))))
const world=read('region'),{flights,airports,log,ring}=world
const fleet=read('fleet')
const archive=JSON.parse(fs.readFileSync(file('coverage')))
for(let i=0;i*500<flights.length;i++){
 const paths=read('paths'+i),block=flights.slice(i*500,i*500+paths.length)
 for(const [j,[real,sim]] of paths.entries())Object.assign(block[j],{real,sim})
 enrich(block,read('reports'+i),i*500).forEach(({real},j)=>block[j].observed=real)
}
restoreStops(world)
for(const f of flights)f.real=f.observed
applyFleet(flights,log,airports,ring,archive,fleet)
const standalone=process.argv.includes('--standalone')
const scheduleFile=standalone?'terminal':'schedule'
const terminal=read(scheduleFile)
assert.equal(terminal.base,createHash('sha256').update(fs.readFileSync(file('fleet'))).digest('hex'))
applyTerminal(flights,airports,log,fleet,terminal,metrics)

// Offline only. Keep the signed-off Phase 2 report untouched and bind the
// small compatibility file to both exact input artifacts. No model requests.
import {verify,identity,noHarm} from '../public/ztl/fleet-review.js'
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const raw=gunzipSync(fs.readFileSync(new URL('../data/fleet-luna-20261113-v1/verified.json.gz',import.meta.url)))
const run=JSON.parse(raw),paths=new Map(run.changed)
assert.equal(run.sourceHash,terminal.base)
assert.equal(run.provider,'luna')
const index=reservations(airports),changed=new Set(),excluded={}
index.legacy=true
for(const f of flights){
 f.demand=!!f.fleet.path&&!f.terminal
 index.commit(f,f.sim)
}
const base={0:terminal.scans['terminal/0/sim'].events,10000:terminal.scans['terminal/10000/sim'].events}
let events={...base}
for(const d of run.decisions){
 if(d.status!=='accepted')continue
 const id=d.changedId
 const e=events[0].find(x=>identity(x)===d.caseId)
 if(!e||e.t!==d.t||d.ids.some(i=>flights[i].terminal||changed.has(i))){
  excluded[id]='Encounter changed with airport scheduling'
  continue
 }
 const result=await verify(e,{caseId:d.caseId,choice:d.choice},flights,airports,events,index)
 if(result.status!=='accepted'){excluded[id]=result.reason;continue}
 const {f,path}=result
 assert.equal(f.id,id)
 assert.deepEqual(path,paths.get(id))
 f.sim=path
 index.commit(f,path)
 changed.add(id)
 events=result.updated
}
assert.equal(changed.size+Object.keys(excluded).length,run.accepted)
const scans={}
for(const floor of [0,10000]){
 const result=await fleetScan(flights,'sim',airports,floor||-Infinity)
 assert.equal(result.events.length,events[floor].length)
 assert.ok(noHarm(events[floor],result.events)&&noHarm(base[floor],result.events))
 scans['terminal/'+floor+'/sim']=result
 console.log('Verified',floor,result.events.length,result.levels)
}
console.log('Rechecked',run.accepted,'compatible',changed.size,'excluded',Object.keys(excluded).length)
const data={reportHash:hash(raw),terminalHash:hash(fs.readFileSync(file(scheduleFile))),excluded,scans}
const proof=standalone?'review-check':'schedule-review'
if(process.argv.includes('--pack')&&!standalone)fs.writeFileSync(file(proof),gzipSync(JSON.stringify(data)))
else assert.deepEqual(read(proof),data)
