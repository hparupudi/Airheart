const pair=e=>e.ids[0]<e.ids[1]?e.ids.join('-'):e.ids[1]+'-'+e.ids[0]
// Some archived intervals round to the same UTC instant at both ends.
// Match those exactly without joining intervals that merely touch.
const overlaps=(a,b)=>a.start<b.end&&b.start<a.end||a.start===b.start&&a.end===b.end
export function matchEpisodes(before){
 const remaining=new Set(before),byPair=Object.groupBy(before,pair)
 return hit=>{
  const prior=byPair[pair(hit)]?.find(p=>remaining.has(p)&&overlaps(p,hit))
  if(prior)remaining.delete(prior)
  return prior
 }
}
export function worsened(prior,hit){
 return hit.rank>prior.rank||hit.duration>prior.duration+.0001||
  hit.slant+.001<prior.slant||hit.minH+.000001<prior.minH||hit.minV+.001<prior.minV||
  hit.start<prior.start-.001||hit.end>prior.end+.001
}
// Match by pair AND interval, consuming each prior episode at most once.
// This also rejects a split or a displaced conflict. Target windows use the
// original episode so a partially cleared target cannot count as a success.
export function conflictDelta(before,after,target){
 const match=matchEpisodes(before)
 for(const hit of after){
  const prior=match(hit)
  const direct=target&&pair(hit)===pair(target)
  if(direct&&(overlaps(hit,target)||prior&&overlaps(prior,target)))return 'Pair still conflicts'
  if(!prior)return 'New conflict'
  if(worsened(prior,hit))return 'Worsened conflict'
 }
}
