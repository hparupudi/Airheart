export function freeze(o){
 if(o&&typeof o==='object'&&!Object.isFrozen(o)){
  Object.values(o).forEach(freeze)
  Object.freeze(o)
 }
 return o
}
export function requireEvidence(value,reason){
 if(!value)throw new RangeError(reason)
}
