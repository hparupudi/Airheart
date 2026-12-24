// Local retrieval over packaged FAA rule cards. This is the classifier used
// for inferred flight rules and unpublished Class E/G. A hosted LLM is not
// called: the replay is offline, paid provider calls need consent, and
// assignments must stay reproducible.
export const cards=[
 {id:'91.135',source:'14 CFR 91.135',topic:'flight-rule',
  text:'Each person operating an aircraft in Class A airspace must conduct that operation under instrument flight rules.',
  keys:['class a','18000','ifr','instrument']},
 {id:'91.155',source:'14 CFR 91.155',topic:'flight-rule',
  text:'VFR weather minima apply in the class of airspace occupied. Airport METAR alone does not establish en-route VMC.',
  keys:['vfr','weather','vmc','metar']},
 {id:'airline-ifr',source:'AIM 5-1 / typical scheduled operations',topic:'flight-rule',
  text:'Scheduled airline and cargo flights with three-letter callsigns are modeled as IFR from departure to arrival.',
  keys:['airline','cargo','airliner','ifr']},
 {id:'jet-ifr',source:'AIM 5-1 / typical turbine operations',topic:'flight-rule',
  text:'Business jets and other turbine transports are modeled as IFR unless a verified VFR record exists.',
  keys:['jet','business','turbine','ifr']},
 {id:'local-vfr',source:'AIM 4-3 / typical local operations',topic:'flight-rule',
  text:'Local light-aircraft and helicopter legs below 10,000 ft are modeled as VFR when no IFR plan or Class A occupancy is present.',
  keys:['local','light','rotor','helicopter','pattern']},
 {id:'ga-vfr',source:'AIM 3-2 / typical GA operations',topic:'flight-rule',
  text:'General aviation below 18,000 ft without an IFR plan or Class A occupancy is modeled as VFR. Squawk 1200 is evidence, not proof.',
  keys:['light','n-number','1200']},
 {id:'squawk',source:'AIM 4-1-20',topic:'flight-rule',
  text:'Code 1200 is the VFR conspicuity code. A discrete transponder code does not by itself establish IFR.',
  keys:['squawk','1200','transponder','discrete']},
 {id:'aim-3-2-2',source:'AIM 3-2-2 / 14 CFR 71.33',topic:'airspace',
  text:'Class A airspace is from 18,000 ft MSL through FL600.',
  keys:['class a','18000','fl600']},
 {id:'aim-3-2-6',source:'AIM 3-2-6',topic:'airspace',
  text:'Unless designated at a lower altitude, Class E begins at 14,500 ft MSL. Elsewhere Class E often begins at 700 ft or 1,200 ft AGL.',
  keys:['class e','14500','agl']},
 {id:'aim-3-2-7',source:'AIM 3-2-7',topic:'airspace',
  text:'Class G is uncontrolled airspace below the floor of overlying controlled airspace.',
  keys:['class g','uncontrolled']},
 {id:'bcd',source:'FAA class airspace polygons, 13 Nov 2026 replay',topic:'airspace',
  text:'Published Class B, C and D volumes take precedence over the modeled Class E/G default when the point is inside the volume and the facility hours apply.',
  keys:['class b','class c','class d','published','polygon']}
]
function tokens(text){
 return String(text||'').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
}
export function retrieve(query,{topic=null,limit=4}={}){
 const want=new Set(tokens(query))
  return cards.filter(card=>!topic||card.topic===topic).map(card=>{
  let score=0
  const text=' '+String(query).toLowerCase()+' '
  for(const key of card.keys)if(text.includes(' '+key+' ')||(!/\d/.test(key)&&text.includes(key)))score+=3
  const bag=new Set(card.keys.flatMap(tokens))
  for(const token of want)if(bag.has(token))score++
  return {id:card.id,source:card.source,text:card.text,score}
 }).filter(card=>card.score>=3).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,limit)
}
export function flightQuery(feat={}){
 return [feat.group,feat.call,feat.type,feat.alt,feat.speed,feat.local?'local':'',
  feat.squawk,feat.plan,(feat.group==='light'||feat.group==='rotor')?'n-number':'',
  feat.alt>=18000?'class a':''].filter(v=>v!=null&&v!=='').join(' ')
}
export function airspaceQuery(point,extra={}){
 const alt=point?.[3]
 return [alt,extra.published,extra.agl,extra.floorAgl,extra.kind?'class '+extra.kind:'',
  alt>=18000?'class a':'',alt>=14500&&alt<18000?'class e 14500':'',
  extra.published?'published '+extra.published:''].filter(v=>v!=null&&v!=='').join(' ')
}
