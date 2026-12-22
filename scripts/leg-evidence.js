// Recover in-region pieces too short to become simulator segments. Match
// routes.py's leg index, ground cut and source filters before joining anything.
import fs from 'node:fs'
import path from 'node:path'
import {gunzipSync,gzipSync} from 'node:zlib'
import {inside} from '../public/engine.js'
import {enrich} from '../public/ztl/benchmark.js'
const dir=process.argv[2]
if(!dir)throw Error('Supply the 13 Nov 2026 traces directory')
const file=name=>new URL('../public/ztl/'+name+'.json',import.meta.url)
const read=file=>JSON.parse(gunzipSync(fs.readFileSync(file)))
const {flights,ring}=read(file('region'))
for(let i=0;i*500<flights.length;i++){
 const paths=read(file('paths'+i)),block=flights.slice(i*500,i*500+paths.length)
 block.forEach((f,j)=>f.real=paths[j][0])
 enrich(block,read(file('reports'+i)),i*500).forEach((f,j)=>block[j].real=f.real)
}
const output={}
let previous,rows,extra=0,retained=0
const ground=p=>p[3]==='ground'
const point=p=>[+p[0].toFixed(3),p[1],p[2],ground(p)?null:p[3],Math.round(p[4]||0),Math.round(p[5]||0)]
for(const [key,parts] of Object.entries(Object.groupBy(flights,f=>f.hex+'/'+f.leg))){
 const {hex,leg}=parts[0]
 if(hex!==previous){
  const d=read(path.join(dir,hex+'.gz'))
  if(d.icao!==hex)throw Error('Address mismatch')
  rows=d.trace.filter(p=>['adsb_icao','adsr_icao'].includes(p[9])&&p[1]&&p[2]&&p[3]!=null&&p[0]>=0&&p[0]<86400)
  previous=hex
 }
 const lo=+leg
 let hi=lo
 const joins=i=>rows[i]&&rows[i+1]&&ground(rows[i])===ground(rows[i+1])&&rows[i+1][0]-rows[i][0]<=300
 while(joins(hi))hi++
 let a=lo,b=hi
 if(lo&&ground(rows[lo-1])&&rows[lo][0]-rows[lo-1][0]<180){
  a--
  while(joins(a-1))a--
  const cut=Math.max(rows[lo][0]-1800,a?(rows[lo][0]+rows[a-1][0])/2:0)
  while(a<lo-1&&rows[a][0]<cut)a++
 }
 if(rows[hi+1]&&ground(rows[hi+1])&&rows[hi+1][0]-rows[hi][0]<180){
  b++
  while(joins(b))b++
  const cut=Math.min(rows[hi][0]+1800,rows[b+1]?(rows[hi][0]+rows[b+1][0])/2:86400)
  while(b>hi+1&&rows[b][0]>cut)b--
 }
 const pieces=[]
 let chunk,last
 for(let i=a;i<=b;i++){
  const r=rows[i],p=point(r)
  if(!inside(p[2],p[1],ring)){chunk=null;continue}
  const dt=last?p[0]-last[0]:Infinity
  if(chunk&&dt<=0)continue
  if(!chunk||dt>(p[3]==null?45:100)||Math.hypot(60*(p[1]-last[1]),49.5*(p[2]-last[2]))>Math.max(.3,dt*.23)){
   chunk={start:i,end:i,points:[]};pieces.push(chunk)
  }
  chunk.end=i;chunk.points.push(p);last=p
 }
 const list=[]
 for(const {start,end,points} of pieces){
  const f=parts.find(f=>Math.abs(f.times[0]-points[0][0])<.006&&Math.abs(f.times[1]-points.at(-1)[0])<.006)
  const item=f?{id:f.id}:{points}
  if(f){
   retained+=f.real.length
   const times=new Set(f.real.map(p=>Math.round(p[0]*100)))
   const missing=points.filter(p=>![-1,0,1].some(n=>times.has(Math.round(p[0]*100)+n)))
   if(missing.length){item.more=missing;extra+=missing.length}
  }else extra+=points.length
  for(const [side,i] of [['before',start-1],['after',end+1]]){
   if(i>=a&&i<=b&&!inside(rows[i][2],rows[i][1],ring))item[side]=point(rows[i])
  }
  list.push(item)
 }
 if(list.filter(x=>x.id!=null).length!==parts.length)throw Error('Segment mismatch '+key)
 output[key]=list
}
console.log({legs:Object.keys(output).length,retained,extra})
fs.writeFileSync(file('leg-evidence'),gzipSync(JSON.stringify(output)))
