export const $=id=>document.getElementById(id)
export const clean=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const icon=name=>'<svg class="icon" aria-hidden="true"><use href="/icons.svg#'+name+'"/></svg>'
export const fmt=n=>n==null?'—':Math.round(n).toLocaleString('en-US')
export function put(el,value){
 if(el.textContent!==String(value))el.textContent=value
}
const pages=[
 ['airspace','Airspace','radar'],['traffic','Traffic','plane'],['conflicts','Conflicts','triangle-alert'],
 ['atc','ATC Instructions','radio'],['simulation','Simulation','sliders-horizontal'],['analytics','Analytics','chart-no-axes-combined']
]
export function workspace(){
 const header=document.querySelector('header')
 header.innerHTML=`<a class="skip" href="#workspace">Skip to workspace</a>
 <div class="brand"><img class="wordmark" src="/airheart.png" width="112" alt="Airheart"></div>
 <span class="environment">Atlanta Replay</span>
 <nav aria-label="Workspaces">${pages.map(([id,label,glyph])=>`<a href="#${id}">${icon(glyph)}${label}</a>`).join('')}</nav>
 <div class="connection" id="connection" role="status">Loading</div>`
 document.querySelector('footer').insertAdjacentHTML('afterend',`<div class="systemBar">
  <span id="playState">Paused</span><span id="sessionDate">13 Nov 2026 UTC</span>
  <span id="sessionSource">Atlanta Center · ZTL</span>
  <span class="space"></span><span id="focusCall" role="status"></span><span>Research simulation only</span>
 </div>`)
 const url=new URL(location.href)
 if(url.searchParams.has('mode')){
  url.searchParams.delete('mode')
  history.replaceState(history.state,'',url)
 }
 $('trafficPage').innerHTML=`<div class="pageHead"><h1>Traffic</h1><span id="rosterCount"></span></div>
 <div class="tools"><label class="searchBox">${icon('search')}<input type="search" id="rosterSearch" aria-label="Search traffic" placeholder="Callsign, type or airport…" autocomplete="off"></label>
 <select id="flightState" aria-label="Flight status"><option value="">All flights</option><option selected>Airborne</option><option>Ground</option><option>Outside time</option></select>
 <button id="rosterReset">Reset</button></div>
 <div class="tableWrap"><table aria-label="Simulated traffic"><thead><tr><th>Callsign</th><th>Type</th><th>From</th><th>To</th><th>Status</th><th>Altitude (ft)</th><th>GS (kt)</th><th>Track</th></tr></thead><tbody id="roster"></tbody></table></div>
 <div class="pager row"><span>Simulated tracks</span><span class="space"></span><button id="earlier">Previous</button><span id="pageNo"></span><button id="later">Next</button></div>`
 for(const el of document.querySelectorAll('[data-icon],[data-i]'))el.outerHTML=icon(el.dataset.icon||el.dataset.i)
 for(const el of document.querySelectorAll('button[title]'))if(!el.textContent.trim()&&!el.hasAttribute('aria-label'))el.setAttribute('aria-label',el.title)
 for(const el of document.querySelectorAll('dialog'))el.setAttribute('aria-labelledby',el.querySelector('h2').id|| (el.querySelector('h2').id=el.id+'Title'))
 const main=$('workspace')
 header.querySelector('.skip').onclick=e=>{e.preventDefault();main.focus()}
 let active,change
 function route(){
  const page=pages.find(p=>p[0]===location.hash.slice(1))||pages[0]
  if(active===page[0])return
  const prior=active
  active=page[0]
  document.body.dataset.page=active
  document.title=page[1]+' · Atlanta Replay · Airheart'
  for(const a of header.querySelectorAll('nav a')){
   if(a.hash==='#'+active){a.setAttribute('aria-current','page');a.scrollIntoView({block:'nearest',inline:'nearest'})}
   else a.removeAttribute('aria-current')
  }
  for(const p of document.querySelectorAll('[data-pages]'))p.hidden=!p.dataset.pages.split(' ').includes(active)
  change?.(active,prior)
  if(prior&&document.activeElement===document.body)main.focus({preventScroll:true})
 }
 addEventListener('hashchange',route)
 for(const grip of document.querySelectorAll('.grip')){
  const parent=grip.parentElement
  grip.tabIndex=0;grip.role='separator'
  grip.setAttribute('aria-label','Inspector width')
  grip.setAttribute('aria-orientation','vertical')
  function resize(size){
   const max=Math.max(326,Math.min(620,parent.clientWidth*.48))
   size=Math.round(Math.min(max,Math.max(326,size)))
   parent.style.setProperty('--side',size+'px')
   for(const [k,v] of Object.entries({min:326,max:Math.round(max),now:size}))grip.setAttribute('aria-value'+k,v)
  }
  grip.onpointerdown=e=>{grip.setPointerCapture(e.pointerId);parent.classList.add('resizing')}
  grip.onpointermove=e=>{if(grip.hasPointerCapture(e.pointerId))resize(parent.getBoundingClientRect().right-e.clientX)}
  grip.onlostpointercapture=()=>parent.classList.remove('resizing')
  grip.onkeydown=e=>{
   if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){
    e.preventDefault()
    resize(e.key==='Home'?326:e.key==='End'?620:grip.nextElementSibling.offsetWidth+(e.key==='ArrowLeft'?20:-20))
   }
  }
  grip.ondblclick=()=>resize(380)
  new ResizeObserver(()=>{
   if(parent.clientWidth&&grip.offsetWidth)resize(grip.nextElementSibling.offsetWidth)
  }).observe(parent)
 }
 return {
  get page(){return active},
  mount(fn){change=fn;route();$('loading').remove()},
  go(id){if(location.hash!=='#'+id)location.hash=id;route()},
  connected(ok){
   put($('connection'),ok?'Connected':'Disconnected')
   $('connection').classList.toggle('offline',!ok)
   $('connection').title=ok?'Local simulation server':'Local server unavailable. Reconnecting…'
  }
 }
}

// Keep the visible rows mounted while only their telemetry changes.
export function trafficTable({getFlights,getState,choose,selected,candidates,legCount}){
 let page=0,last=[],pool,query='',status='Airborne',source
 const size=50
 function render(){
  if($('trafficPage').hidden)return
  const flights=getFlights()
  if(flights!==source||!pool){
   source=flights
   pool=flights.filter(f=>!query||[f.call,f.type,f.hex,...[f.origin,f.dest].map(v=>Array.isArray(v)?v[0]:v)].join(' ').toUpperCase().includes(query))
    .sort((a,b)=>a.call.localeCompare(b.call))
  }
  const subset=status&&status!=='Outside time'&&candidates?candidates():null
  const list=status?pool.filter(f=>(!subset||subset.has(f))&&getState(f)[0]===status):pool
  const total=Math.max(1,Math.ceil(list.length/size))
  page=Math.min(page,total-1)
  const rows=list.slice(page*size,(page+1)*size)
  put($('rosterCount'),legCount?legCount(list):fmt(list.length)+' segments')
  put($('pageNo'),(page+1)+' / '+total)
  $('earlier').disabled=!page;$('later').disabled=page+1>=total
  if(last.length!==rows.length||rows.some((f,i)=>f!==last[i])||!$('roster').children.length){
   const focusIndex=document.activeElement.closest('#roster tr')?.sectionRowIndex
   const focused=last[focusIndex]
   $('roster').innerHTML=rows.map(f=>`<tr><td><button>${clean(f.call)}</button>${f.utc?'<small> '+f.utc+' UTC</small>':''}</td><td>${clean(f.type)}</td>${[f.origin,f.dest].map(v=>'<td>'+clean((Array.isArray(v)?v[0]:v)||'—')+'</td>').join('')}<td></td><td></td><td></td><td></td></tr>`).join('')||'<tr><td colspan="8" class="empty">No flights match. Change the search or reset filters.</td></tr>'
   last=rows
   if(focused){
    const target=$('roster').rows[rows.indexOf(focused)]?.querySelector('button')
    ;(target||$('rosterSearch')).focus({preventScroll:true})
   }
  }
  rows.forEach((f,i)=>{
   const row=$('roster').rows[i]
   const active=f===selected()
   if(row.classList.contains('selected')!==active){
    row.classList.toggle('selected',active)
    row.querySelector('button').setAttribute('aria-current',String(active))
   }
   getState(f).forEach((v,j)=>put(row.cells[4+j],v))
  })
 }
 $('roster').onclick=e=>{
  const row=e.target.closest('tr')
  if(row&&last[row.sectionRowIndex]){choose(last[row.sectionRowIndex]);render()}
 }
 function reset(){
  query=$('rosterSearch').value.trim().toUpperCase()
  status=$('flightState').value;page=0;pool=null;render()
 }
 $('rosterSearch').oninput=$('flightState').onchange=reset
 $('rosterReset').onclick=()=>{$('rosterSearch').value=$('flightState').value='';reset()}
 $('earlier').onclick=()=>{page--;render();$('roster').parentElement.parentElement.scrollTop=0}
 $('later').onclick=()=>{page++;render();$('roster').parentElement.parentElement.scrollTop=0}
 return render
}
