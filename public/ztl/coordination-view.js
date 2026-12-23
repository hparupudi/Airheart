import {exercise} from './exercise.js'
import {clock} from './sample.js'
import {geography} from './authority.js'
const $=id=>document.getElementById(id)
const titles={initiate:'Transfer initiated',accept:'Accepted · control unchanged',commit:'Control transferred',
 evaluate:'Track and restrictions reviewed',frequency:'Frequency issued',radio:'Radio contact',observe:'Track observation',
 minimumFuel:'Minimum fuel declared',request:'Assistance requested',identify:'Identification established'}
export function coordinationView(world,now,seek,selected){
 const box=$('exerciseDialog'),channel=$('channel'),filter=$('eventFilter'),scenario=$('exercise')
 const ledgers=[exercise().ledger,exercise(true).ledger]
 function render(){
  if(!box.open)return
  const t=Math.floor(now()),ledger=ledgers[scenario.selectedIndex],s=ledger.snapshot(t)
  const f=s.flights.EX1,x=s.transfers[f.pending],role=s.roles[f.owner]
  $('coordTime').textContent=clock(t)+' UTC'
  $('coordState').textContent=[f.owner,role.operator,'Control v'+f.version,'Radio '+(f.radio||'unknown'),
   x?x.id+' → '+x.to+' · '+(x.expires<=t?'expired':x.status):'No open transfer'].join('  ·  ')
  const delivered=f.notices.filter(n=>n.kind==='minimumFuel'&&n.delivered).length
  $('coordAdvisory').textContent=f.minimumFuel?'Minimum fuel · EX1 crew at 00:00:10 UTC · '+delivered+' relays delivered · No automatic priority':'No minimum fuel declaration yet'
  const flight=selected()
  // Use only earlier reports. Historical coverage has no controller/operator record.
  const p=flight?.parts?.map(f=>f.real.findLast(row=>row[0]<=t)).filter(Boolean).at(-1)
  const candidate=p&&t-p[0]<=30?geography({},p,world.airports):null
  $('coordRecorded').textContent=flight?flight.call+' · Historical authority unknown · '+(candidate?'Modeled '+candidate[0]+' · '+candidate[1]:'No recent airborne observation'):'Select a flight in Traffic to inspect historical coverage. Historical authority is unknown.'
  const q=filter.value.trim().toLowerCase()
  const rows=ledger.log.filter(e=>e.time<=t&&(!channel.value||channel.value===e.channel)&&
    [e.flight,e.type,e.id,e.reason,e.source,e.recipient,e.transferId,titles[e.type]].join(' ').toLowerCase().includes(q)).reverse()
  const frag=document.createDocumentFragment()
  for(const e of rows){
   const tr=document.createElement('tr')
   for(const text of [clock(e.time),e.source+(e.recipient?' → '+e.recipient:''),e.transferId||'—',titles[e.type]||e.reason]){
    const td=document.createElement('td');td.textContent=text;tr.append(td)
   }
   frag.append(tr)
  }
  $('coordRows').replaceChildren(frag)
  $('coordEmpty').hidden=!!rows.length
 }
 $('openCoord').onclick=()=>{seek(now());box.showModal();render()}
 $('coordClose').onclick=()=>box.close()
 channel.onchange=scenario.onchange=filter.oninput=render
 $('coordSeek').oninput=()=>{seek(+$('coordSeek').value);render()}
 return ()=>{if(box.open){$('coordSeek').value=Math.min(300,now());render()}}
}
