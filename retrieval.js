import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'

import {profile} from './public/ztl/profiles.js'
const {docs,passages:archive}=JSON.parse(gunzipSync(readFileSync(new URL('./manuals/faa.json.gz',import.meta.url))))
const orders=JSON.parse(gunzipSync(readFileSync(new URL('./manuals/orders.json.gz',import.meta.url))))
const passages=orders.concat(archive.filter(p=>p.book==='TRN'))
const lookup=new Map([...archive,...orders].map(p=>[p.id,p]))
const tokens=s=>s.toLowerCase().match(/\d+-\d+-\d+|[a-z]{3,}/g)||[]
const index=new Map(),lengths=[]
for(const [i,p] of passages.entries()){
 const words=tokens([p.section,p.heading,p.text].join(' '))
 lengths.push(words.length)
 const tf=new Map()
 for(const w of words)tf.set(w,(tf.get(w)||0)+1)
 for(const [term,n] of tf){
  if(!index.has(term))index.set(term,[])
  index.get(term).push([i,n])
 }
}
const avg=lengths.reduce((s,x)=>s+x,0)/lengths.length
export function search(query,limit=8,{date,book,groups}={}){
 const {edition}=profile(date)
 if(!edition)return []
 const scope=query.match(/\b(\d+-\d+(?:-\d+)?)\b|appendix\s+([ab])\b/i)
 const ref=scope?.[1]||scope?.[2]?.toUpperCase()
 const eligible=p=>(!book||p.book===book)&&(!p.edition||p.edition===edition)&&(!groups||groups.includes(p.group))
 // Okapi BM25, k1=1.2 and b=0.75, plus exact numbered paragraph matches.
 const scores=new Map()
 if(ref)for(const [i,p] of passages.entries()){
  if(eligible(p)&&(p.section===ref||p.group===ref))scores.set(i,p.text.startsWith(ref+'.')?1000:500)
 }
 for(const term of new Set(tokens(query.slice(0,600)))){
  const list=index.get(term)
  if(!list)continue
  const idf=Math.log(1+(passages.length-list.length+.5)/(list.length+.5))
  for(const [i,n] of list){
   const score=idf*n*2.2/(n+1.2*(.25+.75*lengths[i]/avg))
   const p=passages[i]
   if(!eligible(p)||p.heading==='Table of Contents'||/\. \. \. \./.test(p.text))continue
   const exact=p.section===term?(p.text.startsWith(term+'.')?24:8):0
   scores.set(i,(scores.get(i)||0)+score+exact)
  }
 }
 return [...scores].sort((a,b)=>b[1]-a[1]).slice(0,limit).map(([i])=>passages[i])
}
export function source(id){
 const p=lookup.get(id)
 if(!p)return null
 const d=p.edition==='CC'?{order:'JO 7110.65CC Corrected',url:'https://www.faa.gov/documentLibrary/media/Order/7110.65CC_Basic_dtd_12-24-26_Corrected.pdf'}:docs[p.book]
 return {...p,order:d.order,url:d.url+'#page='+p.page}
}
const topics={
 ARTCC:['4-5-1 vertical separation minima altitude flight level','5-5-4 radar separation en route miles','5-6-1 vectoring controlled airspace','5-4-5 transferring controller handoff'],
 TRACON:['5-5-4 terminal radar separation minima','5-6-1 vectoring separation approach','5-7-1 speed adjustment restrictions','5-9-1 vectors final approach course'],
 Ground:['3-7-2 taxi ground movement operations route','3-7-4 runway proximity hold short','3-7-1 ground traffic movement conflict','3-7-3 ground operations taxiing'],
 Tower:['3-10-3 same runway separation arrival','3-9-6 same runway separation departure','3-10-8 withholding landing clearance','3-10-6 anticipating separation']
}
export function retrieve(kind,c){
 const queries=[...topics[kind]]
 const options={date:c.date,book:'ATC'}
 const requested={minimumFuel:'2-1-8',handoff:'5-4-5',receiving:'5-4-6',pointOut:'5-4-7',emergency:'10-2',automation:'13-1',relief:'A',weatherDeviation:'B',sensitive:'2-1-31'}[c.scenario]
 const surface=c.event!=='air'
 const details=c.details||{}
 const context=(details.operations||[]).flat().join(' ').toLowerCase()
 if(kind==='Tower'&&context.includes('takeoff'))queries[3]='3-9-11 cancellation takeoff clearance'
 if(kind==='Ground'&&context.includes('parking'))queries[3]='3-10-9 runway exiting taxi'
 if(kind==='TRACON'&&details.pair?.some(p=>p.verticalRateFpm>500))queries[3]='5-8-1 radar departures departure separation'
 if(kind==='ARTCC'&&c.failed?.includes('Acceleration limit'))queries[3]='5-7-3 speed assignments altitude'
 if(surface&&/\b(fg|bkn00[1-4]|ovc00[1-4])\b/i.test(JSON.stringify(details.weather)))queries[3]='3-1-12 visually scanning runways visibility'
 const results=[]
 if(requested)queries.unshift(requested.length===1?'Appendix '+requested:requested)
 if(queries.length>4)queries.pop()
 for(const query of queries){
  const section=query.startsWith('Appendix')?requested:query.split(' ')[0]
  const hits=search(query,80,options)
  const p=hits.find(x=>x.book==='ATC'&&(x.section===section||x.group===section)&&!results.includes(x))
  if(p)results.push(p)
 }
 // Retrieve one additional case-specific operating passage beyond the role anchors.
 const dynamic=[surface?'airport traffic control sequencing':'separation monitoring radar aircraft',
   ...(c.failed||[]),context.slice(0,190),details.pair?.some(p=>p.verticalRateFpm>500)?'climb departure':'',
   details.pair?.some(p=>p.verticalRateFpm< -500)?'descent approach':'',
   c.runway?'runway exit':'',c.spanSec>60?'safety alert traffic advisories':''].join(' ')
 const groups=[...new Set(results.map(r=>r.group).concat(['2-1','2-4',...(c.applicableSections||[])]))]
 const dynamicHit=search(dynamic,120,{...options,groups}).find(p=>p.text.length>250&&!results.some(r=>r.section===p.section))
 if(dynamicHit)results.push(dynamicHit)
 const training=kind==='ARTCC'?'en route radar simulation scenarios speed control conflict separation':
  kind==='TRACON'?'terminal radar simulation approach separation vectoring scenarios':
  kind==='Tower'?'tower local control runway airport traffic scenario simulation':'ground control tower airport taxi simulation scenarios'
 const page=search(training,600,{book:'TRN',date:c.date}).find(x=>x.text.length>240&&
   (kind==='ARTCC'?/en route/i:/terminal|tower/i).test(x.heading+' '+x.text))
 if(page)results.push(page)
 return results.map(p=>({id:p.id,order:source(p.id).order,pdfPage:p.page,paragraph:p.section||p.heading,excerpt:p.text}))
}
