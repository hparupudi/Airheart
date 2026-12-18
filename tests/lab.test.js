import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {scan,conflict,step,evaluate,move,distance,course,fuelRate,reportWind,incursions} from '../public/engine.js'
import {createScenario,isUS} from '../public/scenario.js'
import {normalize,importTraffic,parseWeather,parseZones} from '../providers.js'
import {analyze} from '../agents.js'

const read=name=>JSON.parse(fs.readFileSync(new URL('../public/data/'+name+'.json',import.meta.url)))
const nav=read('nasr'),map=read('map'),models=read('models')
const data={nav,map,models,winds:read('winds'),replay:read('replay')}
const flight={fa_flight_id:'TEST1',ident:'TEST',origin:{code_icao:'KSFO'},destination:{code_icao:'KJFK'},
  aircraft_type:'A320',last_position:{latitude:40,longitude:-102,altitude:310,groundspeed:438,heading:90},waypoints:[38,-115,40,-100,41,-85]}
test('geodesic across date line',()=>{
  const a={lat:55,lon:179.9},b=move(a,90,100)
  assert.ok(b.lon<0)
  assert.ok(Math.abs(distance(a,b)-100)<1e-6)
  assert.ok(Math.abs(course(a,b)-90)<1e-6)
})
test('separation must overlap in time, including between samples',()=>{
  const pt=(x,z)=>({lat:0,lon:x,alt:z})
  const a=[pt(-.1,0),pt(.1,0)]
  assert.equal(conflict(a,[pt(0,1000),pt(0,1000)]),null)
  assert.equal(conflict(a,[pt(0,999),pt(0,999)]).seconds,5)
  assert.equal(conflict(a,[pt(-.1,3000),pt(-.1,300)]),null)
})
test('aircraft-specific engine grid rejects extrapolation and responds to flight profile',()=>{
  const model=models.B738
  const f=fuelRate(model,67000,34000,440,0)
  assert.ok(f>0&&f<3)
  assert.ok(fuelRate(model,67000,34000,440,1500)>f)
  assert.notEqual(f,fuelRate(models.A320,67000,34000,440,0))
  assert.equal(fuelRate(model,10,34000,440,0),null)
  assert.equal(fuelRate(null,10,34000,440,0),null)
})
test('all 183 archive flights arrive on the modeled side',()=>{
  const {flights,env,start}=createScenario(data)
  assert.equal(flights.length,183)
  assert.equal(scan(flights,start,env).length,0)
  const m=evaluate(flights,start)
  for(let t=0;t<24000;t+=2){
    for(const f of flights)step(f,2,start+t,env)

  }
  const done=evaluate(flights,start+24000)
  assert.equal(done.arrived,183);assert.ok(done.burn>m.burn)
  assert.deepEqual(flights.flatMap(f=>f.missedFixes),[])
  assert.ok(flights.every(f=>f.mass>f.dry&&Math.abs(f.alt-f.path.at(-1)[3])<350))
})
test('US footprint and provider coordinate / altitude conventions',()=>{
  assert.ok(isUS(61.2,-150,map)&&isUS(21.4,-158,map)&&isUS(40,-102,map))
  assert.ok(!isUS(51,-80,map))
  const f=normalize({...flight,filed_altitude:360},nav)
  assert.equal(f.alt,31000);assert.equal(f.filedAltitude,36000)
  assert.equal(f.path[f.k][2],-100);assert.equal(f.path.at(-1)[0],'KJFK')
  const pos=normalize({...flight,origin:null,destination:null,waypoints:[]},nav)
  assert.equal(pos.incomplete,true);assert.equal(pos.source,'Position only')
})
test('bounded paging, region rotation, deduplication, detail join and fix decoding',async()=>{
  const calls=[]
  const result=await importTraffic({limit:12,nav,map,request:async url=>{
    calls.push(url)
    if(url.includes('/search'))return {flights:[structuredClone(flight)],links:{next:'https://different.example/ignored?cursor=next'}}
    if(url.endsWith('/route'))return {fixes:[{name:'TST',latitude:40,longitude:-90}]}
    return {flights:[{fa_flight_id:'TEST1',route:'DCT TST',filed_altitude:340}]}
  }})
  assert.equal(calls.length,12);assert.ok(calls.every(c=>c.startsWith('/flights/')))
  assert.ok(calls.some(c=>c.includes('cursor=next')))
  assert.equal(result.flights.length,1);assert.equal(result.flights[0].route,'DCT TST')
  assert.equal(result.flights[0].path[1][0],'TST')
  assert.equal(result.summary.details,1);assert.equal(result.summary.routes,1)
})
test('zero budget refuses requests and a rate limit preserves partial results',async()=>{
  let count=0
  const request=async()=>{if(++count>1)throw Error('HTTP 429');return {flights:[flight]}}
  await assert.rejects(importTraffic({limit:0,nav,map,request}));assert.equal(count,0)
  const response=await importTraffic({limit:100,nav,map,request})
  assert.equal(response.flights.length,1);assert.equal(count,2);assert.equal(response.summary.stop,'HTTP 429')
})
test('wind direction, observation expiry and restriction holes',()=>{
  const reports=parseWeather(Buffer.from('latitude,longitude,altitude_ft_msl,wind_dir_degrees,wind_speed_kt,observation_time\n40,-80,32000,270,75,2026-01-01T00:00:00Z'))
  const f={lat:40,lon:-80,alt:32000}
  assert.equal(reportWind(reports,f,reports[0][5])[0],75)
  assert.deepEqual(reportWind(reports,f,reports[0][5]+8000),[0,0])
  const ring=d=>[[-80-d,40-d],[-80+d,40-d],[-80+d,40+d],[-80-d,40+d]]
  const zones=parseZones([{geometry:{type:'Polygon',coordinates:[ring(1),ring(.5)]},properties:{}}])
  assert.equal(incursions(f,zones).length,0);assert.equal(incursions({...f,lat:40.7},zones).length,1)
})
test('OpenAI review sends training context to both agents and rejects invented options',async()=>{
  let count=0
  const send=async(url,req)=>{
    const body=JSON.parse(req.body)
    assert.equal(body.store,false)
    assert.ok(body.instructions.includes('7110.65'))
    const results=count++?[{index:0,choice:2},{index:1,choice:0,reason:'Test'}]:[{index:0,conflict:true},{index:1,conflict:true}]
    return {ok:true,json:async()=>({output:[{content:[{type:'output_text',text:JSON.stringify({results})}]}]})}
  }
  const out=await analyze('fake',[{index:0,choices:[{}]},{index:1,choices:[{}]}],send)
  assert.deepEqual(out,[{index:1,choice:0,reason:'Test'}]);assert.equal(count,2)
})

import {Outcomes} from '../public/outcomes.js'
import {smoothPath,point} from '../public/engine.js'
test('distinct detected, pending, resolved, lost and missed pairs with separate AI outcomes',()=>{
  const s=new Outcomes(),[a,b,c,d]=['a','b','c','d'].map(id=>({id,call:id}))
  const pairs=[{a,b,seconds:200},{a:c,b:d,seconds:250}]
  s.observe(pairs,1);s.observe(pairs,10)
  s.review(pairs[0],10,true);s.review(pairs[1],10,false)
  s.apply(pairs[0],10,'OpenAI')
  s.loss(c,d,100);s.loss(b,d,101)
  s.observe([],110)
  const fleet=[a,b,c,d],pending=s.report(120,fleet)
  assert.equal(pending.detected,2);assert.equal(pending.missed,1)
  assert.equal(pending.pending,1);assert.equal(pending.unresolved,1)
  assert.equal(pending.aiMissed,1);assert.equal(pending.aiApplied.successRate,null)
  const final=s.report(500,fleet)
  assert.equal(final.successRate,50);assert.equal(final.aiApplied.successRate,100)
  assert.equal(final.resolved,1)
})
test('AI attribution requires a new prediction absent from the no-action trajectory',()=>{
  const {flights,env,start}=createScenario(data)
  const [a,b,c]=flights
  const s=new Outcomes()
  s.observe([{a,b,seconds:190}],start,env)
  s.apply({a,b},start,'OpenAI')
  s.observe([{a,b:c,seconds:100}],start+1,env)
  assert.equal(s.report(start+1,flights).aiIntroduced,1)
})
test('turn guides keep the exact fixes and align incoming and outgoing courses',()=>{
  const p=[['A',34,-100,35000,400],['B',35,-100,35000,400],['C',35,-98,35000,400]]
  const route=smoothPath(p)
  route.forEach((leg,i)=>assert.deepEqual(leg.at(-1),point(p[i])))
  const incoming=course(route[1].at(-2),route[1].at(-1)),outgoing=course(route[1].at(-1),route[2][0])
  assert.ok(Math.abs(incoming-outgoing)<8)
})
test('all remaining replay fixes are captured without intervention',()=>{
  const {flights,env,start}=createScenario(data)
  for(const f of flights){
    const k=f.k
    for(let t=0;t<24000&&!f.arrived;t+=2)step(f,2,start+t,env)
    assert.deepEqual(f.missedFixes,[],f.call)
    assert.equal(f.k,f.path.length)
    for(const p of f.path.slice(k))assert.ok(f.trail.some(([lat,lon])=>lat===p[1]&&lon===p[2]),f.call+' '+p[0])
  }
})

import {recorded,compare} from '../public/observed.js'
const records=read('observed')
test('one verified track per flight and no unmatched records',()=>{
  const {flights,start}=createScenario(data)
  assert.deepEqual(flights.map(f=>f.id).sort(),Object.keys(records).sort())
  for(const {points,departure,arrival} of Object.values(records)){
    assert.equal(departure[1],points[0][0])
    assert.equal(arrival[0],points.at(-1)[0])
    assert.ok(points.every((p,i)=>!i||p[0]>points[i-1][0]))
  }
  const result=compare(flights,records,start)
  assert.equal(result.paired,176)
  assert.ok(result.meanNM>0)
  assert.equal(result.gaps,5);assert.equal(result.landed,2);assert.ok(Number.isFinite(result.meanSpeed))
})
test('recorded positions interpolate across short spans but exclude gaps and landed legs',()=>{
  const r={points:[[1,40,-90,32000,400,359],[11,40,-89.98,33000,420,1],[160,40,-89,33000,420,5]]}
  assert.equal(recorded(r,0).status,'Before takeoff')
  assert.equal(recorded(r,6).alt,32500)
  assert.equal(recorded(r,6).track,0)
  assert.equal(recorded(r,6).gs,410)
  assert.equal(recorded(r,11).lat,40)
  assert.equal(recorded(r,14).status,'Coverage gap')
  assert.equal(recorded(r,161).status,'Landed')
})
