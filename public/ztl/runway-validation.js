import {ends,runwayCycle} from './runway-reference.js'

// These tolerances are data-integrity checks only. Never rotate a saved path.
const delta=(a,b)=>[(b[1]-a[1])*60*Math.cos(a[0]*Math.PI/180),(b[0]-a[0])*60]
const distance=(a,b)=>Math.hypot(...delta(a,b))
const coord=([lat,lon])=>Number.isFinite(lat)&&Math.abs(lat)<=90&&Number.isFinite(lon)&&Math.abs(lon)<=180
export function validateRunway(airports,id,name,index){
 const key=id+' '+name,field=airports[id],ref=ends[key]
 const result=(status,threshold=null)=>Object.freeze({key,cycle:runwayCycle,status,threshold:threshold&&Object.freeze(threshold)})
 const matches=field?.run?.filter(r=>r[0]===name||r[1]===name)||[]
 if(!ref||matches.length!==1)return result('unmatched')
 const row=matches[0],side=row[0]===name?0:1
 if(index!=null&&field.run[index]!==row)return result('index mismatch')
 const a=row.slice(2+2*side,4+2*side),b=row.slice(4-2*side,6-2*side)
 const [strip,lat,lon,heading,offset,ty,tx]=ref,start=[lat,lon]
 if(![a,b,start].every(coord)||!Number.isFinite(heading))return result('review')
 const [x,y]=delta(a,b),angle=Math.abs((Math.atan2(x,y)*180/Math.PI-heading+540)%360-180)
 if(distance(b,start)<.1&&distance(a,start)>.3&&angle>150)return result('reversed')
 const end=ends[id+' '+row[1-side]]
 if(!end||end[0]!==strip||!coord(end.slice(1,3))||distance(b,end.slice(1,3))>=.1||
    distance(a,start)>=.1||angle>=30||!Math.hypot(x,y))return result('review')
 if(!offset&&ty==null&&tx==null)return result('validated',start)
 // A displaced landing threshold must lie on the surveyed axis, inside the
 // physical strip, at the declared distance. Never substitute the pavement end.
 const threshold=[ty,tx]
 if(!coord(threshold)||!(offset>0))return result('threshold mismatch')
 const [u,v]=delta(start,threshold),rad=heading*Math.PI/180
 const along=u*Math.sin(rad)+v*Math.cos(rad),sideways=u*Math.cos(rad)-v*Math.sin(rad)
 if(along<=0||along>=distance(start,end.slice(1,3))||Math.abs(sideways)>.01||
    Math.abs(along-offset/6076.11549)>.01)return result('threshold mismatch')
 return result('validated',threshold)
}

export function validateSchedule(airports,events){
 return Object.freeze(events.map(e=>validateRunway(airports,e.id,e.runway,e.index)))
}
