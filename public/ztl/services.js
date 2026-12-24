// Airspace service matrix. Collision risk stays separate from regulatory
// pairwise ATC separation. Unknown inputs do not unlock reduced criteria.
export const obligations=['required-separation','target-resolution','sequencing','traffic-advisories','wake','none','indeterminate']
const jets=new Set('A20N A21N A306 A30B A310 A319 A320 A321 A332 A333 A339 A359 A35K A388 B37M B38M B39M B712 B733 B734 B735 B737 B738 B739 B744 B748 B752 B753 B762 B763 B764 B772 B77L B77W B788 B789 B78X BCS1 BCS3 CRJ1 CRJ2 CRJ7 CRJ9 E135 E145 E170 E190 E295 E45X E75L E75S MD11 ASTR BE40 BE4W C25A C25B C25C C25M C501 C510 C525 C550 C560 C56X C650 C680 C68A C700 C750 CL30 CL35 CL60 E35L E50P E545 E550 E55P EA50 F2TH F900 FA10 FA20 FA50 FA6X FA7X FA8X G150 G280 GA5C GA6C GA7C GALX GL5T GL7T GLEX GLF4 GLF5 GLF6 H25B H25C HA4T HDJT LJ31 LJ35 LJ45 LJ55 LJ60 PC24 PRM1 SF50'.split(' '))
const light=new Set('C140 C150 C152 C170 C172 C175 C177 C182 C185 C206 C208 C210 P28A P28B P28R P32R SR20 SR22 DA40 DA42 M20P BE33 BE35 BE36 BE55 BE58 PA31 PA34 PA44 C310 C340 C402 C414 C421 RV10 RV12'.split(' '))
export function propulsion(type){
 if(!type||type==='?')return {turbojet:null,weightClass:null,reason:'Aircraft type missing'}
 if(jets.has(type))return {turbojet:true,weightClass:'turbojet',reason:'Type designator is a turbojet in the research list'}
 if(light.has(type))return {turbojet:false,weightClass:'light',reason:'Type designator is a light airplane; certified weight is still unverified'}
 return {turbojet:null,weightClass:null,reason:'Weight and propulsion are unverified for this type'}
}
export function pairKind(a,b){
 if(!['IFR','VFR'].includes(a)||!['IFR','VFR'].includes(b))return 'UNKNOWN'
 if(a==='IFR'&&b==='IFR')return 'IFR-IFR'
 if(a==='VFR'&&b==='VFR')return 'VFR-VFR'
 return 'IFR-VFR'
}
export function service(kind,airspace){
 if(kind==='UNKNOWN'||airspace==='UNKNOWN')return row('indeterminate','Flight rule or airspace unknown',{})
 if(airspace==='F')return row('indeterminate','Class F is not applicable in the United States',{})
 if(kind==='IFR-IFR'){
  if(airspace==='G')return row('none','Class G has no ATC separation service; IFR see-and-avoid is not a pairwise ATC minimum',{source:'AIM 3-2-7'})
  return row('required-separation','Standard IFR separation in controlled airspace',{h:5,v:1000,source:'AIM 3-2-1 / JO 7110.65 4-5-1, 5-5-4'})
 }
 if(airspace==='A')return row('required-separation','Class A occupancy is modeled as IFR; standard IFR separation applies',{h:5,v:1000,source:'14 CFR 91.135 / JO 7110.65 4-5-1'})
 if(kind==='IFR-VFR'){
  if(airspace==='B')return row('required-separation','Class B IFR/VFR separation',{v:500,source:'JO 7110.65 7-9-4'})
  if(airspace==='C')return row('required-separation','Class C IFR/VFR separation',{v:500,targetResolution:true,source:'JO 7110.65 7-8-3'})
  if(['D','E'].includes(airspace))return row('traffic-advisories','No VFR separation service in Class '+airspace+'; IFR separation from other IFR remains',{source:'AIM 3-2-5 / 3-2-6'})
  return row('none','No pairwise ATC separation obligation modeled in Class '+airspace,{source:'AIM 3-2 / JO 7110.65 2-1-21'})
 }
 if(kind==='VFR-VFR'){
  if(airspace==='B')return row('required-separation','Class B VFR/VFR separation',{v:500,source:'JO 7110.65 7-9-4'})
  if(airspace==='C')return row('sequencing','Class C VFR/VFR sequencing and mandatory traffic advisories',{source:'JO 7110.65 7-8-2'})
  if(airspace==='D')return row('sequencing','Class D sequences VFR traffic; no VFR separation service',{source:'AIM 3-2-5'})
  return row('none','No pairwise ATC separation obligation for VFR/VFR in Class '+airspace,{source:'AIM 3-2-6 / JO 7110.65 2-1-21'})
 }
 return row('indeterminate','Unsupported pair',{})
}
function row(obligation,reason,extra){return {obligation,reason,...extra}}
export function classBCriteria(a,b){
 const left=propulsion(a?.type),right=propulsion(b?.type)
 if(left.turbojet===true||right.turbojet===true)return {h:1.5,v:500,reason:'Turbojet participant: 1.5 NM or 500 ft',known:true}
 if(left.weightClass==='light'&&right.weightClass==='light')
  return {h:0,v:500,targetResolution:false,reason:'Both types modeled light; unverified target resolution is not credited, so 500 ft applies',known:true}
 return {h:1.5,v:500,reason:'Weight or propulsion unverified; modeled Class B mixed/VFR uses 1.5 NM or 500 ft',known:true}
}
