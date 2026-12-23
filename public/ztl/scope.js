// Explicit research subset. Do not fall through to ordinary radar handling.
const supported=new Set(('1-1 1-2 2-1 2-2 2-3 2-4 2-5 2-6 2-7 2-10 4-1 4-2 4-3 4-4 4-5 4-6 4-7 4-8 5-1 5-2 5-3 5-4 5-5 5-6 5-7 5-8 5-13 7-1 9-3 10-1 10-2 10-3 10-4 13-1 A B').split(' '))
const excluded=new Set(['2-1-11','2-1-12','2-1-16','2-1-22','2-1-23','2-1-25','2-1-27','2-1-31'])
export function scope(id){
 const section=id.split('-').slice(0,2).join('-')
 if(!supported.has(section)||excluded.has(id))return 'unsupported'
 if(id!==section&&!(/^2-1-([1-9]|[12][0-9]|3[01])$|^5-4-([1-9]|10)$/).test(id))return 'unsupported'
 return 'limited'
}
export function legacyOnly(world){
 if(world?.ledger||world?.mode==='causal')throw new RangeError('Retrospective inputs disabled in causal mode')
}
