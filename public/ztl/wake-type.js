// The asterisk in Appendix A qualifies the designator. Preserve it for audit.
import {wakeTypes,wakeAnnotations,wakeEdition} from './ztl-wake.js'
const weights={J:'super',H:'heavy',L:'large',S:'small','S+':'small'}
export function wakeCategory(type){
 const row=Object.hasOwn(wakeTypes,type)?wakeTypes[type]:null
 if(!row)return {type:type||null,cwt:null,weightClass:null,page:null,icaoWtc:null,faaWeight:null,source:'missing',
  reason:!type||type==='?'?'Aircraft type missing':'No unambiguous FAA type row'}
 const [cwt,w,page,icaoWtc]=row
 return {type,cwt,icaoWtc,faaWeight:w,effective:wakeEdition.effective,weightClass:cwt==='E'?'B757':weights[w],page,designator:wakeAnnotations[type]??type,
  source:wakeEdition.order,reason:'FAA JO 7360.1K Appendix A, PDF page '+page}
}
