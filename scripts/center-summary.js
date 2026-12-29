// Derive a playback-independent public table from both private study reports.
// Publish counts only. Never include aircraft keys, decisions or source records.
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {studyDirectory} from './center-study-dir.js'
import {digest} from './luna-budget.js'
import {centerModes} from '../public/ztl/center-policy.js'

const dir=studyDirectory(),modes=Object.keys(centerModes)
const schedule=digest(readFileSync(new URL('../public/ztl/schedule.json',import.meta.url)))
const counts=row=>Object.fromEntries(['high','artcc'].map(field=>{
 const value=row[field]
 assert.ok(Number.isSafeInteger(value)&&value>=0)
 return [field,value]
}))
const plans={}
let baseline
for(const mode of modes){
 const input=JSON.parse(gunzipSync(readFileSync(new URL(mode+'.json.gz',dir))))
 const read=name=>readFileSync(new URL(mode+'/'+name,dir),'utf8')
 const report=JSON.parse(read('report.json'))
 assert.equal(input.schedule,schedule)
 assert.equal(report.plan.binding,read('baseline'))
 assert.equal(report.provider,'gpt-6-luna')
 assert.equal(report.plan.key,mode)
 assert.equal(report.crossProfile,modes.find(m=>m!==mode))
 assert.deepEqual(report.initial,input.initial)
 assert.deepEqual(report.deterministic,input.deterministic)
 if(baseline)assert.deepEqual(report.initial,baseline)
 baseline=report.initial
 plans[mode]={initial:counts(report.initial[mode]),deterministic:counts(report.deterministic),
  combined:counts(report.combined),crossScore:counts(Object.fromEntries(['high','artcc'].map(k=>[k,report.crossScore[k].remaining])))}
}
const files={}
for(const suffix of ['initial',...modes]){
 const name='center-'+suffix
 const bytes=readFileSync(new URL('../public/ztl/'+name+'.json',import.meta.url))
 const packed=JSON.parse(gunzipSync(bytes))
 assert.equal(packed.schedule,schedule)
 if(suffix!=='initial')assert.equal(packed.key,suffix)
 files[name]=digest(bytes)
}
const data={schedule,plans,files}
const moduleText='// Derived by scripts/center-summary.js from the November 13 Center study.\nexport const centerResults='+JSON.stringify(data,null,1)+'\n'
writeFileSync(new URL('../public/ztl/center-results.js',import.meta.url),moduleText)
