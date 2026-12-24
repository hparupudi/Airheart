// Synthetic fixtures only. Historical findings stay verified-only.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {infer,persist,applyTransition,samplePersistent,hashId} from '../public/ztl/flight-rules.js'
import {lookup,pairAirspace} from '../public/ztl/airspace.js'
import {service,pairKind,classBCriteria,propulsion} from '../public/ztl/services.js'
import {evaluate} from '../public/ztl/evaluate.js'
import {reportAt,vfrAirportEligible,parseMetar,useMetar,flightWeather} from '../public/ztl/weather.js'
import {surveillance,verticalNeed,visualNeed,proceduralNeed} from '../public/ztl/surveillance.js'
import {assignment,monteCarlo,overlay,conflictRole,listed} from '../public/ztl/modes.js'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {gunzipSync} from 'node:zlib'

const {airports}=JSON.parse(gunzipSync(readFileSync(new URL('../public/ztl/region.json',import.meta.url))))
useAtlantaAirspace(airports)
const metar=JSON.parse(readFileSync(new URL('../public/ztl/metar.json',import.meta.url)))
const airliner={hex:'A1',call:'DAL123',type:'B738',origin:['KATL','Atlanta'],dest:['KCLT','Charlotte']}
const ga={hex:'B2',call:'N123AB',type:'C172',origin:['KPDK','DeKalb'],dest:['KPDK','DeKalb']}
const heli={hex:'C3',call:'N45HX',type:'R44',origin:['KFTY','Fulton'],dest:['KFTY','Fulton']}

test('airline IFR prior persists and Class A requires IFR',()=>{
 const path=[[0,33.64,-84.43,1200,160,90],[600,33.7,-84.2,8000,280,40],[1800,34.2,-83.5,31000,450,20]]
 const ctx=persist(airliner,path)
 assert.equal(ctx.rule,'IFR')
 assert.equal(ctx.provenance,'inferred')
 assert.equal(ctx.calibrated,false)
 assert.ok(ctx.reasons.some(r=>/airline|Airline|Class A/i.test(r)))
 assert.equal(infer(airliner,[0,33.64,-84.43,20000,400,20]).rule,'IFR')
})
test('GA local pattern can infer VFR; missing features stay missing; squawk 1200 is not proof',()=>{
 const low=infer(ga,[10,33.87,-84.3,1800,90,180])
 assert.equal(low.rule,'VFR')
 assert.ok(low.features.missing.includes('transponder code'))
 assert.ok(low.features.missing.includes('flight plan'))
 const high=infer(ga,[10,33.87,-84.3,12000,140,90])
 assert.equal(high.rule,'VFR')
 const squawk=infer(ga,[10,33.87,-84.3,12000,140,90],{squawk:'1200'})
 assert.equal(squawk.rule,'VFR')
 assert.ok(squawk.reasons.some(r=>/1200/.test(r)))
 const discrete=infer(ga,[10,33.87,-84.3,4500,120,90],{squawk:'4521'})
 assert.ok(discrete.reasons.some(r=>/does not establish IFR/.test(r)))
 assert.equal(infer(heli,[10,33.8,-84.5,900,70,10]).rule,'VFR')
 assert.ok(['IFR','VFR'].includes(high.rule))
 assert.ok(high.retrieved.length)
})
test('verified rules stay immutable and transitions need explicit modeled eligibility',()=>{
 const verified=infer(ga,[0,33.8,-84.3,2000,90,0],{verified:{rule:'IFR',reasons:['Clearance transcript']}})
 assert.equal(verified.rule,'IFR')
 assert.equal(verified.provenance,'verified')
 const vfr={rule:'VFR',features:{group:'light'}}
 assert.equal(applyTransition(vfr,{type:'ifr-pickup',modeled:false,eligible:true,clearance:true}).accepted,false)
 assert.equal(applyTransition(vfr,{type:'ifr-pickup',modeled:true,eligible:true,clearance:false}).accepted,false)
 assert.equal(applyTransition(vfr,{type:'ifr-pickup',modeled:true,eligible:false,clearance:true}).accepted,false)
 assert.equal(applyTransition(vfr,{type:'ifr-pickup',modeled:true,eligible:true,clearance:true,classA:true}).accepted,false)
 assert.equal(applyTransition(vfr,{type:'ifr-pickup',modeled:true,eligible:true,clearance:true}).rule,'IFR')
 const ifr={rule:'IFR',features:{group:'light'}}
 assert.equal(applyTransition(ifr,{type:'ifr-cancel',modeled:true,eligible:true,cancellation:true,vmc:false}).accepted,false)
 assert.equal(applyTransition(ifr,{type:'ifr-cancel',modeled:true,eligible:true,cancellation:true,vmc:true}).rule,'VFR')
 assert.equal(applyTransition({rule:'IFR',features:{group:'airliner'}},{type:'ifr-cancel',modeled:true,eligible:true,cancellation:true,vmc:true}).accepted,false)
})
test('seeded Monte Carlo assignments are persistent and reproducible',()=>{
 const path=[[0,33.8,-84.3,3500,120,90],[100,33.81,-84.29,3600,120,90]]
 const unknown={hex:'Z9',call:'N9ZZ',type:'BE20',origin:['KATL','A'],dest:['KCLT','C']}
 const mapped=persist(unknown,path)
 assert.ok(['IFR','VFR'].includes(mapped.rule))
 const a=samplePersistent(unknown,path,{},13),b=samplePersistent(unknown,path,{},13)
 assert.equal(a.rule,b.rule)
 assert.ok(['IFR','VFR'].includes(a.rule))
 assert.equal(hashId('Z9',13),hashId('Z9',13))
 const flight={...unknown,id:0,real:path,sim:path}
 assert.equal(assignment(flight,'real','montecarlo',13).rule,assignment(flight,'real','montecarlo',13).rule)
})
test('airport METAR cannot grant en-route VMC or a missing-weather transition',()=>{
 const report=reportAt(metar.stations,'KATL',50000)
 assert.equal(report.missing,false)
 assert.ok(parseMetar(report.text).visibilitySM>=3)
 const eligible=vfrAirportEligible(report,'D')
 assert.equal(eligible.eligible,true)
 assert.match(eligible.reason,/en-route VMC remains unknown/)
 assert.equal(reportAt(metar.stations,'KXYZ',50000).missing,true)
 assert.equal(vfrAirportEligible({missing:true},'E').eligible,null)
 useMetar(metar)
 const recorded=persist(airliner,[[0,33.64,-84.43,1200,160,90]],{weather:flightWeather({origin:['KATL']},50000)})
 const absent=persist(airliner,[[0,33.64,-84.43,1200,160,90]])
 assert.equal(recorded.rule,absent.rule)
 assert.equal(absent.features.missing.includes('weather'),true)
 assert.equal(recorded.features.missing.includes('weather'),false)
 assert.equal(flightWeather({origin:['KXYZ']},50000),null)
})
test('3D lookup covers A–G defaults, published B/C/D, modeled E/G and Class F',()=>{
 assert.equal(lookup([1000,33.64,-84.43,18000]).class,'A')
 assert.equal(lookup([1000,33.64,-84.43,60000]).class,'A')
 assert.equal(lookup([1000,33.64,-84.43,60001]).class,'E')
 assert.equal(lookup([1000,33.64,-84.43,15000]).class,'E')
 assert.equal(lookup([44000,33.64,-84.42,1800]).class,'B')
 assert.equal(lookup([44000,33.64,-84.42,13000]).class,'E')
 assert.equal(lookup([44000,33.64,-84.42,13000]).coverage,'modeled')
 assert.equal(lookup([1000,34.5,-84.0,3000]).class,'E')
 assert.equal(lookup([1000,34.5,-84.0,1400]).class,'G')
 assert.match(lookup([1000,34.5,-84.0,3000]).note,/terrain grid are unavailable/)
 assert.equal(lookup([1000,33.64,-84.43,null]).class,'UNKNOWN')
 assert.equal(lookup([1000,33.64,-84.43,18000]).classF,'not applicable')
 const pair=pairAirspace([1000,33.64,-84.42,1800],[1000,34.5,-84.0,3000])
 assert.equal(pair.controlling,'B')
})
test('service matrix distinguishes B/C/D/E/G and does not inherit B obligations',()=>{
 assert.equal(pairKind('IFR','VFR'),'IFR-VFR')
 assert.equal(service('VFR-VFR','B').obligation,'required-separation')
 assert.equal(service('IFR-VFR','B').v,500)
 assert.equal(service('IFR-VFR','C').targetResolution,true)
 assert.equal(service('VFR-VFR','C').obligation,'sequencing')
 assert.equal(service('VFR-VFR','D').obligation,'sequencing')
 assert.equal(service('IFR-VFR','D').obligation,'traffic-advisories')
 assert.equal(service('VFR-VFR','E').obligation,'none')
 assert.equal(service('VFR-VFR','G').obligation,'none')
 assert.equal(service('IFR-IFR','E').obligation,'required-separation')
 assert.equal(service('UNKNOWN','B').obligation,'indeterminate')
 assert.equal(service('VFR-VFR','UNKNOWN').obligation,'indeterminate')
 assert.equal(service('VFR-VFR','F').obligation,'indeterminate')
 assert.equal(propulsion('B738').turbojet,true)
 assert.equal(classBCriteria({type:'B738'},{type:'C172'}).h,1.5)
 assert.equal(classBCriteria({type:'C172'},{type:'C152'}).known,true)
 assert.equal(classBCriteria({type:'C172'},{type:'C152'}).v,500)
})
test('historical evaluate stays verified-only; inferred no-obligation is not compliant',()=>{
 const a={id:0,call:'DAL1',type:'B738',lat:33.64,lon:-84.42,baro:8000,rules:null,quality:{valid:true}}
 const b={id:1,call:'AAL2',type:'A320',lat:33.65,lon:-84.42,baro:8000,rules:null,quality:{valid:true}}
 const hist=evaluate({mode:'historical',a,b,nm:2,ft:200})
 assert.equal(hist.classification,'INDETERMINATE')
 assert.equal(hist.modeled,false)
 const ifr={rule:'IFR',provenance:'inferred'}
 const vfr={rule:'VFR',provenance:'inferred'}
 const unknownAir={...a,lat:34.5,lon:-84.0,baro:3000}
 const unknownB={...b,lat:34.51,lon:-84.0,baro:3000}
 const missing=evaluate({mode:'inferred',a:unknownAir,b:unknownB,nm:2,ft:200,ruleA:vfr,ruleB:vfr,t:1000})
 assert.equal(missing.airspace.controlling,'E')
 assert.equal(missing.classification,'NO_OBLIGATION')
 const highA={...a,baro:16000,lat:34.5,lon:-84},highB={...b,baro:16000,lat:34.51,lon:-84}
 const none=evaluate({mode:'inferred',a:highA,b:highB,nm:2,ft:200,ruleA:vfr,ruleB:vfr,t:1000})
 assert.equal(none.classification,'NO_OBLIGATION')
 assert.notEqual(none.classification,'COMPLIANT')
 assert.equal(none.simulated,true)
 assert.equal(none.collisionRisk.inside,true)
})
test('unknown surveillance and RVSM do not unlock reduced minima; visual needs authorization',()=>{
 assert.equal(surveillance(8000).h,5)
 assert.equal(surveillance(8000,{mode:'fusion',identified:true,trk:false,symbol:true,isr:false}).h,3)
 const rvsm=verticalNeed(30000,31000,{})
 assert.equal(rvsm.unknown,true)
 assert.equal(visualNeed(null,{}, {},4000,200).authorized,false)
 assert.equal(visualNeed({procedure:'visual'}, {}, {},4000,200).authorized,false)
 assert.equal(proceduralNeed({}).authorized,false)
 const a={id:0,type:'B738',lat:33.64,lon:-84.42,baro:4000,quality:{valid:true}}
 const b={id:1,type:'C172',lat:33.641,lon:-84.42,baro:4200,quality:{valid:true}}
 const mixed=evaluate({mode:'inferred',a,b,nm:1.2,ft:200,t:44000,
  ruleA:{rule:'IFR',provenance:'inferred'},ruleB:{rule:'VFR',provenance:'inferred'}})
 assert.equal(mixed.airspace.controlling,'B')
 assert.equal(mixed.classification,'MODELED_SHORTFALL')
 const light=evaluate({mode:'inferred',a:{...a,type:'C172'},b:{...b,type:'C152'},nm:1.2,ft:200,t:44000,
  ruleA:{rule:'VFR',provenance:'inferred'},ruleB:{rule:'VFR',provenance:'inferred'}})
 assert.equal(light.classification,'MODELED_SHORTFALL')
})
test('Monte Carlo overlay reports a distribution rather than a best run',()=>{
 const pathA=[[0,34.5,-84,16000,200,90],[20,34.5,-83.99,16000,200,90]]
 const pathB=[[0,34.51,-84,16000,200,90],[20,34.51,-83.99,16000,200,90]]
 const world={flights:[
  {id:0,hex:'G1',call:'N11AA',type:'C172',origin:['KPDK','P'],dest:['KAHN','A'],real:pathA,sim:pathA},
  {id:1,hex:'G2',call:'N22BB',type:'C152',origin:['KPDK','P'],dest:['KAHN','A'],real:pathB,sim:pathB}
 ]}
 const report={events:[{ids:[0,1],t:10,horizontal:0.6,verticalFt:0,assessment:{classification:'INDETERMINATE'},uncertainty:{nm:0,ft:0}}]}
 const inferred=overlay(report,world,'real','inferred')
 assert.equal(inferred.simulated,true)
 assert.equal(inferred.roles.unresolved,0)
 const poor=overlay({events:[{...report.events[0],assessment:{classification:'INSUFFICIENT_TELEMETRY'},issues:['gap']}]},world,'real','inferred')
 assert.ok(['MODELED_SHORTFALL','MODELED_COMPLIANT','NO_OBLIGATION','ADVISORY','SEQUENCING'].includes(poor.rows[0].classification))
 assert.notEqual(conflictRole(poor.rows[0].classification),'unresolved')
 const mc=monteCarlo(report,world,'real',{seeds:[13,29,47]})
 assert.equal(mc.runs.length,3)
 assert.ok(mc.distribution)
 assert.match(mc.note,/best run/)
})
test('inferred conflicts follow IFR/VFR and airspace class; inferred outcomes are cleared or modeled losses',()=>{
 assert.equal(conflictRole('MODELED_SHORTFALL'),'conflict')
 assert.equal(conflictRole('INDETERMINATE'),'unresolved')
 assert.equal(conflictRole('INSUFFICIENT_TELEMETRY'),'unresolved')
 assert.equal(conflictRole('ADVISORY'),'cleared')
 assert.equal(conflictRole('SEQUENCING'),'cleared')
 assert.equal(conflictRole('NO_OBLIGATION'),'cleared')
 assert.equal(conflictRole('MODELED_COMPLIANT'),'cleared')
 assert.equal(listed('ADVISORY','open'),false)
 assert.equal(listed('MODELED_SHORTFALL','open'),true)
 assert.equal(listed('INDETERMINATE','open'),true)
 const ifr={rule:'IFR',provenance:'inferred'}
 const vfr={rule:'VFR',provenance:'inferred'}
 const a={id:0,call:'DAL1',type:'B738',lat:33.64,lon:-84.42,baro:8000,quality:{valid:true}}
 const b={id:1,call:'N123AB',type:'C172',lat:33.641,lon:-84.42,baro:8200,quality:{valid:true}}
 const classB=evaluate({mode:'inferred',a,b,nm:1.2,ft:200,t:44000,ruleA:ifr,ruleB:vfr})
 assert.equal(classB.airspace.controlling,'B')
 assert.equal(classB.classification,'MODELED_SHORTFALL')
 assert.equal(conflictRole(classB.classification),'conflict')
 const dA={...a,call:'N11AA',type:'C172',lat:33.875,lon:-84.302,baro:1800}
 const dB={...b,call:'N22BB',type:'C152',lat:33.876,lon:-84.302,baro:1900}
 const classD=evaluate({mode:'inferred',a:dA,b:dB,nm:0.4,ft:100,t:44000,ruleA:vfr,ruleB:vfr})
 assert.equal(classD.airspace.controlling,'D')
 assert.equal(classD.classification,'SEQUENCING')
 assert.equal(conflictRole(classD.classification),'cleared')
 const mixedD=evaluate({mode:'inferred',a:{...dA,type:'B738'},b:dB,nm:0.4,ft:100,t:44000,ruleA:ifr,ruleB:vfr})
 assert.equal(mixedD.classification,'ADVISORY')
 assert.equal(conflictRole(mixedD.classification),'cleared')
 const modeledE=evaluate({mode:'inferred',a:{...dA,lat:34.5,lon:-84.0,baro:3000},b:{...dB,lat:34.51,lon:-84.0,baro:3100},
  nm:0.4,ft:100,t:44000,ruleA:vfr,ruleB:vfr})
 assert.equal(modeledE.airspace.controlling,'E')
 assert.equal(modeledE.classification,'NO_OBLIGATION')
 assert.equal(conflictRole(modeledE.classification),'cleared')
 const highA={...dA,baro:16000,lat:34.5,lon:-84},highB={...dB,baro:16000,lat:34.51,lon:-84}
 const none=evaluate({mode:'inferred',a:highA,b:highB,nm:2,ft:200,t:1000,ruleA:vfr,ruleB:vfr})
 assert.equal(none.classification,'NO_OBLIGATION')
 assert.equal(conflictRole(none.classification),'cleared')
 const ifrPair=evaluate({mode:'inferred',a:{...a,baro:20000,lat:34.5,lon:-84},b:{...b,type:'A320',baro:20200,lat:34.51,lon:-84},
  nm:2,ft:200,t:1000,ruleA:ifr,ruleB:ifr})
 assert.equal(ifrPair.airspace.controlling,'A')
 assert.equal(ifrPair.classification,'MODELED_SHORTFALL')
 assert.equal(conflictRole(ifrPair.classification),'conflict')
 const classG=evaluate({mode:'inferred',a:{...dA,baro:1000,lat:34.5,lon:-84.0},b:{...dB,baro:1100,lat:34.51,lon:-84.0},
  nm:0.6,ft:100,t:1000,ruleA:ifr,ruleB:ifr})
 assert.equal(classG.airspace.controlling,'G')
 assert.equal(classG.classification,'NO_OBLIGATION')
 assert.equal(conflictRole(classG.classification),'cleared')
 const mixedClass=evaluate({mode:'inferred',a:{...a,baro:8000},b:{...b,baro:8200,lat:34.5,lon:-84.0},
  nm:1.2,ft:200,t:44000,ruleA:ifr,ruleB:ifr})
 assert.equal(mixedClass.classification,'MODELED_SHORTFALL')
 assert.notEqual(conflictRole(mixedClass.classification),'unresolved')
})
