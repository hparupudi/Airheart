import {$,clean} from '../workspace.js'
import {clock} from './sample.js'
import {speaker} from './flight-history.js'
import {enrouteRow} from './artcc.js'

export function historyButton(row,flight){
 const [at,,kind,site,text]=row,el=document.createElement('button')
 el.dataset.phase=row.phase||'note'
 if(row.speaker)el.dataset.speaker=row.speaker
 if(row.transfer)el.dataset.transfer=row.transfer
 el.innerHTML='<time>'+clock(at)+'</time><b>'+clean(flight.call)+'</b><small class="facility">'+
  clean(site)+' · '+clean(kind)+'</small><div class="message"><strong>'+clean(speaker(row))+
  '</strong> · '+clean(text)+(row.transfer?' <small>'+clean(row.transfer)+'</small>':'')+'</div>'
 el.title=[row.source,row.original,'Jump to '+clock(at)+' UTC'].filter(Boolean).join(' · ')
 return el
}

export function showFlightLog(bundle,id,title,jump){
 const list=$('flightRows'),rows=(bundle.byFlight.get(id)||[]).filter(row=>enrouteRow(row,bundle.flights,'sim'))
 $('logTitle').textContent=bundle.flights[id].call+' · Flight log'
 $('logSummary').textContent=title+' · Segment '+id+' · '+rows.length+' ZTL ARTCC entries · UTC · Simulated radio'
 const frag=document.createDocumentFragment()
 for(const row of rows){
  const el=historyButton(row,bundle.flights[row[1]])
  el.onclick=()=>{$('flightLog').close();jump(id,row[0])}
  frag.append(el)
 }
 list.replaceChildren(frag)
 if(!rows.length)list.textContent='No entries recorded for this segment.'
 $('flightLog').showModal()
 list.scrollTop=0
}
