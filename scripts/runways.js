// Fill visual gaps only. Do not use approximate field associations for runway clearances.
import {readFileSync,writeFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
const file=new URL('../public/ztl/region.json',import.meta.url)
const data=JSON.parse(gunzipSync(readFileSync(file)))
const fields=Object.values(data.airports)
for(const a of fields)delete a.extra
for(const {tags,geometry} of JSON.parse(readFileSync(process.argv[2])).elements){
 if(tags.area==='yes'||!geometry?.length)continue
 const pts=geometry.map(p=>[p.lat,p.lon])
 const [y,x]=pts[0],[v,u]=pts.at(-1)
 const len=Math.hypot((v-y)*60,(u-x)*49.5)
 if(len<.08)continue
 let min=Math.min(.8,len*.5+.2),field
 for(const a of fields){
  const d=Math.hypot((a.p[0]-(y+v)/2)*60,(a.p[1]-(x+u)/2)*49.5)
  if(d<min){min=d;field=a}
 }
 if(!field||field.run.length)continue
 const [l='',r='']=(tags.ref||'').split('/')
 ;(field.extra??=[]).push([l,r,y,x,v,u,Math.min(250,(parseFloat(tags.width)||18)*3.28)])
}
console.log('Mapped runways',fields.filter(a=>a.run.length||a.extra).length)
writeFileSync(file,gzipSync(JSON.stringify(data),{level:3}))
