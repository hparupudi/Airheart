// Half-open research windows. The next scheduled change is a review boundary.
export const replayDate='2026-11-13'
const notices=[
 ['801','2026-03-18','helicopter'],['802','2026-05-19','traffic advisories'],
 ['803','2026-10-28','separation'],['804','2026-10-28','visual separation'],
 ['805','2026-06-19','multiple runways'],['806','2026-09-14','MEARTS'],
 ['807','2026-10-18','ASDE','2027-06-10'],['808','2026-12-24','helicopter separation','2027-06-10']
]
export function profile(date=replayDate){
 if(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||
    new Date(date).toISOString().slice(0,10)!==date||date<'2026-07-09'||date>='2027-06-10')return {date,review:'Outside indexed interval'}
 return {date,edition:date<'2026-12-24'?'BB':'CC',
  notices:notices.filter(([,from,,to='2026-12-24'])=>from<=date&&date<to).map(([id,,topic])=>({id,topic,review:true}))}
}
