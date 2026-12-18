import {step,forecast,conflict} from './engine.js'
const key=(a,b)=>[a.id,b.id].sort().join('|')
export class Outcomes{
  records=new Map()
  shadows=new Map()
  entry(a,b){
    const id=key(a,b)
    if(!this.records.has(id))this.records.set(id,{id,calls:[a.call,b.call],actions:[],reviews:[]})
    return this.records.get(id)
  }
  loss(a,b,t,initial=false){
    const r=this.entry(a,b)
    r.loss??=t
    if(initial)r.initial=true
  }
  review(p,t,confirmed){
    this.entry(p.a,p.b).reviews.push({t,confirmed})
  }
  apply(p,t,by){
    const r=this.entry(p.a,p.b)
    r.actions.push({t,by})
    r.until=Math.max(r.until||0,t+480)
    if(by==='OpenAI'){
      // Parallel trajectory without the applied AI command, using identical wind and time steps.
      if(!this.shadows.has(p.a.id))this.shadows.set(p.a.id,{flight:{...p.a},until:t+480})
      else this.shadows.get(p.a.id).until=t+480
    }else this.shadows.delete(p.a.id)
  }
  advance(t,dt,env){
    for(const [id,s] of this.shadows){
      if(t>=s.until){this.shadows.delete(id);continue}
      step(s.flight,dt,t,env,true)
    }
  }
  observe(pairs,t,env){
    this.active=new Set(pairs.map(p=>key(p.a,p.b)))
    for(const {a,b,seconds} of pairs){
      const r=this.entry(a,b)
      if(r.detected==null&&r.loss==null){
        r.detected=t
        r.until=t+480
        const sa=this.shadows.get(a.id),sb=this.shadows.get(b.id)
        if(sa||sb){
          const x=sa?.flight||a,y=sb?.flight||b
          if(!conflict(forecast(x,t,env),forecast(y,t,env)))r.aiIntroduced=t
        }
      }
      r.closest=t+seconds
    }
  }
  report(t,flights){
    const fleet=new Map(flights.map(f=>[f.id,f]))
    const rows=[...this.records.values()].map(r=>{
      const pair=r.id.split('|').map(id=>fleet.get(id))
      const status=r.initial?'initial':r.loss!=null?(r.detected==null?'missed':'unresolved'):
        pair.some(f=>f?.stationary)?'incomplete':
        pair.some(f=>f?.arrived)||(!this.active.has(r.id)&&t>=r.until)?'resolved':'pending'
      return {...r,status}
    })
    const count=(list,name)=>list.filter(r=>r.status===name).length
    const summary=list=>{
      const resolved=count(list,'resolved'),unresolved=count(list,'unresolved')
      return {detected:list.filter(r=>r.detected!=null).length,resolved,unresolved,missed:count(list,'missed'),
        initial:count(list,'initial'),pending:count(list,'pending'),incomplete:count(list,'incomplete'),
        successRate:resolved+unresolved?100*resolved/(resolved+unresolved):null}
    }
    const reviewed=rows.filter(r=>r.reviews.some(v=>typeof v.confirmed==='boolean'&&(r.loss==null||v.t<r.loss)))
    const confirmed=reviewed.filter(r=>r.reviews.some(v=>v.confirmed&&(r.loss==null||v.t<r.loss)))
    const ai=rows.filter(r=>r.actions.some(v=>v.by==='OpenAI'&&(r.loss==null||v.t<r.loss)))
    return {...summary(rows),aiIntroduced:rows.filter(r=>r.aiIntroduced!=null).length,
      aiReviewed:reviewed.length,aiDetected:confirmed.length,
      aiMissed:reviewed.filter(r=>r.loss!=null&&!confirmed.includes(r)).length,
      aiApplied:summary(ai),rows}
  }
}
