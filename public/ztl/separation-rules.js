// Research profile for 2026-11-13. Each row describes a supported subset.
// Eligibility flags denote verified facts for BOTH aircraft throughout a slice.
export const edition='JO 7110.65BB Chg 3 + N JO 7110.803–805'
function rule(name,source,applies,requires,h=null,v=null,seconds=null,exception='',authorization=null){
 return {name,source:edition+' §'+source,applies,requires,h,v,seconds,exception,authorization}
}
export const rules=Object.fromEntries(Object.entries({
 vertical:rule('IFR altitude','4-5-1','IFR','Comparable verified levels',null,1000,null,'Non-RVSM / high altitude 2000, oceanic supersonic 4000, high military 5000'),
 eram:rule('Center radar','5-5-4d','ERAM','Identification, reliable surveillance',5,null,null,'10 NM from FL600'),
 reduced:rule('Three-mile area','5-5-4d3','ERAM through FL230','Inside displayable area, reliable symbols and eligible sensor',3,null,null,'','Facility directive'),
 terminal:rule('Terminal radar','5-5-4a–c','Single, Fusion or STARS','Mode, range or symbol',3,null,null,'5 for ISR, multi or beyond range. TRK unsupported'),
 final:rule('Reduced final','5-5-4j','Established final ≤10 NM','Surveillance, runway occupancy, tower display and visibility',2.5,null,null,'Wake still applies','7210.3 §10-4-14'),
 passing:rule('Passing or diverging','5-5-7a1','Terminal','Monitored, no touch, passed or crossed ≥15°',null,null,null,'No slow refresh'),
 dependent:rule('Dependent finals','5-9-6','Adjacent established finals','Stagger and centerline spacing',[1,1.5,2],null,null,'Turn-on requires 3 NM or 1000 ft','Approved pair'),
 independent:rule('Dual independent','5-9-7','Separate parallel finals','NTZ, monitoring, published approaches',null,null,null,'Turn-on requires 3 NM or 1000 ft','7210.3 §10-4-10'),
 visual:rule('Pilot-applied visual','7-2-1','Terminal ≤10000 ft','Sight, weather, acknowledgment, prior and ensuing separation',null,null,null,'No super lead or merge below 500 ft','ATC instruction'),
 multiple:rule('Parallel visual','7-4-4','Multiple runway visual','Established, advised and no overtaking',null,null,null,'Requires valid visual separation in this subset','Visual clearance'),
 departure:rule('Successive departures','5-8-3a,c1','Same or close parallel','Immediate divergence, identification',1,null,null,'No wake. RNAV same runway 10°','Departure clearances'),
 simultaneous:rule('Parallel departures','5-8-3b','Parallel same direction','≥2500 ft, ≥15°, identification',null,null,null,'Wake checked separately','Departure clearances'),
 mixed:rule('Class B/C mixed','7-8-3, 7-9-4','IFR and VFR','Service and target resolution or B weight/propulsion',1.5,500,null,'ISR restricts lateral credit'),
 formation:rule('Formation unit','2-1-13, 5-5-8','Established formation','Membership or standard external unit',null,null,null,'Add 1 NM per external unit','Formation approved'),
 procedural:rule('Longitudinal','6-4-2a3','Non-distance en route','Same reported fix and maintained 44 kt advantage',null,null,180),
 wake:rule('Wake overlay','5-5-4f–i','Verified relationship','Leader, follower, applicable table and measurement instant',[3,3.5,4,5,6,7,8,10],null,null,'Threshold measured at leader crossing'),
 takeoff:rule('Takeoff interval','3-9-6f','Same or close parallel','Category pair and takeoff time',null,null,[120,180], 'Time method only')
}).map(([id,r])=>[id,{id,...r}]))

export function vertical(a,b,nonRVSM=false,context={}){
 const high=Math.max(a,b)
 if(high>60000&&context.militaryPair===true)return 5000
 if(high>45000&&context.oceanicSupersonic===true)return 4000
 return high>41000||nonRVSM&&Math.min(a,b)>=29000?2000:1000
}
// The archived terminal proxy is opt-in. It is never a service determination.
export function minima(a,b,linked=false,scenario='common'){
 const high=Math.max(a,b),terminal=high<=16000&&linked&&['terminal','nonrvsm'].includes(scenario)
 const protect=scenario==='guard'||scenario==='guardRVSM'
 const h=high>=60000||protect?10:terminal?3:5
 const v=vertical(a,b,['nonrvsm','guard','strict'].includes(scenario))
 if(protect)return {h,v,context:'Planning buffer'}
 return {h,v,context:terminal?'Terminal proxy':high>=60000?'FL600+':'En route / unknown'}
}
export const insideLimits=(nm,ft,{h,v})=>nm<h&&ft<v
const number=x=>Number.isFinite(x)&&x>=0
const yes=(c,...keys)=>keys.every(k=>c[k]===true)
const fusion=c=>c.mode==='fusion'&&c.isr===false&&c.symbol===true
const single=c=>['asr','dtas','mssr'].includes(c.mode)
const terminal=c=>single(c)||fusion(c)||c.mode==='stars'||c.mode==='fusion'&&c.isr===true
export function radar(c,z){
 if(c.identified!==true||c.trk!==false)return
 if(c.mode==='eram'){
  const reduced=z<=23000&&yes(c,'directive','inArea','displayable','reliable','symbols3')&&
   (c.trackBased===true||number(c.range)&&c.range<=(c.mssr===true?60:40))
  return {id:reduced?'reduced':'eram',h:reduced?3:z>=60000?10:5}
 }
 if(!terminal(c)||single(c)&&!number(c.range))return
 const near=single(c)&&c.range<(c.mode==='mssr'?60:40)
 return {id:'terminal',h:near||fusion(c)?3:5}
}

// Wake applicability is independent of the radar/procedure decision. A table
// lookup requires a verified relationship, not a guess from two track angles.
export function wake(w){
 if(w?.kind==='none')return {h:0}
 if(w?.kind==='nowgt')return {h:10}
 if(w?.kind==='enroute'){
  if(w.lead==='super'&&number(w.level)&&number(w.knots)){
   const h=w.level<=24000&&w.knots<250?{heavy:6,large:7,B757:7,small:8,super:5}[w.follow]:5
   if(h)return {h}
  }
  if(w.lead==='heavy'&&['small','large','B757','heavy','super'].includes(w.follow))return {h:['heavy','super'].includes(w.follow)?4:5}
  if(w.lead==='B757'&&w.follow==='small')return {h:4}
  return
 }
 if(!w||!/^[A-F]$/.test(w.lead)||!/^[B-I]$/.test(w.follow))return
 const i='BCDEFGHI'.indexOf(w.follow)
 if(w.kind==='takeoff'&&number(w.spacing)&&w.spacing<2500){
  const seconds=w.lead==='A'?180:'BD'.includes(w.lead)||w.lead==='C'&&i>=3?120:null
  if(seconds&&number(w.elapsed))return {seconds,elapsed:w.elapsed,h:0}
 }
 if(w.kind==='behind'||w.kind==='threshold'){
  const threshold=w.kind==='threshold'
  const table={A:[5,6,6,7,7,7,8,8],B:[3,4,4,5,5,5,5,threshold?6:5],
   C:[null,null,null,3.5,3.5,3.5,5,threshold?6:5],D:[3,4,4,5,5,5,threshold?6:5,threshold?6:5],
   E:[,,,,,,,4],F:threshold?[,,,,,,,4]:[]}
  const h=table[w.lead][i]
  if(h&&(!threshold||w.atThreshold===true))return {h}
 }
}
export function procedure(c,a,b,z,nm,ft,w){
 const id=c.procedure,s=c.spacing,assigned=!!a.runway&&!!b.runway
 const adjacent=assigned&&a.runway!==b.runway&&number(s)&&c.parallel===true
 const established=assigned&&a.approach&&b.approach&&c.established===true
 if(!yes(c,'authorized','coordinated'))return
 if(id==='procedural'){
  if(yes(c,'sameFix','nonDistance','enroute')&&number(c.speedAdvantage)&&c.speedAdvantage>=44&&number(c.elapsed))
   return {seconds:180,elapsed:c.elapsed,h:0}
  return
 }
 if(!terminal(c)||!radar(c,z))return
 switch(id){
 case 'final':
  if(established&&a.runway===b.runway&&number(c.finalNM)&&c.finalNM<=10&&
    (fusion(c)||single(c)&&c.slant===true&&c.range<=40)&&number(c.occupancy)&&c.occupancy<=50&&
    Number.isInteger(c.rotArrivals)&&c.rotArrivals>=250&&yes(c,'representative','rotCurrent','ctrd','quickGlance','turnoffsVisible','towerVisible'))return {h:2.5}
  break
 case 'passing':
  if((fusion(c)||c.mode==='asr')&&yes(c,'normalRefresh','monitored','noTouch')&&
    (yes(c,'reciprocal','passed')||c.crossed===true&&number(c.angle)&&c.angle>=15&&c.angle<=180))return {h:0}
  break
 case 'independent':case 'dependent':
  if(!adjacent||!a.approach||!b.approach||!yes(c,'published','monitored','sameFinalProtected'))break
  if(c.turnOn===true)return {h:3}
  if(!established)break
  if(id==='independent'&&s>=3600&&yes(c,'ntz','dual'))return {h:0}
  if(id==='dependent'&&s>=2500&&s<=9000&&c.staggered===true)return {h:s<=3600?1:s<=8300?1.5:2}
  break
 case 'visual':case 'multiple':
  if(id==='multiple'&&!(adjacent&&established&&yes(c,'advised','noOvertake','centerlines')))break
  if(z<=10000&&yes(c,'inSight','maintainVisual','acknowledged','weather','before','after','trafficIssued','performanceChecked')&&
   yes(c,'inCommunication','otherReachable')&&(c.converging===false||c.otherAdvised===true)&&
   c.superLead===false&&(c.merge===false||ft>=500))return {h:0}
  break
 case 'departure':case 'simultaneous':
  if(!assigned||!a.departure||!b.departure||!number(c.idNM)||c.idNM>1||!number(c.turnNM)||c.turnNM>2||
    !number(c.angle)||c.angle>180||!yes(c,'sameAirport','performanceChecked'))break
  if(id==='simultaneous'&&adjacent&&s>=2500&&c.sameDirection===true&&c.angle>=15)return {h:0}
  if(id==='departure'&&(a.runway===b.runway||adjacent&&s<2500)&&w?.h===0&&!w.seconds&&
     c.angle>=(a.runway===b.runway&&c.bothRnavSid===true?10:15))return {h:1}
 }
}
