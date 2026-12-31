"""On-policy fine-tuning with two persistent Airheart processes. No outcome tables."""
from pathlib import Path
from collections import Counter
import json, copy, random, time, sys, hashlib
import torch
from torch import nn
from torch.distributions import Categorical

run, initial = map(Path,sys.argv[1:3])
cfg=dict(seed=240403,updates=60,batchPerMode=144,epochs=4,mini=128,lr=.00042,
         clip=.15,entropy=.02,gamma=.99,lam=.95,validationStart=69120)
device=torch.device('cuda' if torch.cuda.is_available() else 'cpu')
torch.set_num_threads(3)
torch.manual_seed(cfg['seed'])
random.seed(cfg['seed'])
modes=['standardized','context']
base=json.loads(initial.read_text())
assert base['encoder']==hashlib.sha256(Path(__file__).with_name('policy.mjs').read_bytes()).hexdigest()
def read(p):
    end=time.monotonic()+1200
    while not p.exists():
        if time.monotonic()>end: raise TimeoutError(p)
        time.sleep(.015)
    return json.loads(p.read_text())
seq=0
def send(mode,body):
    path=run/mode/f'request{seq}.json'
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(body))
    tmp.replace(path)
worlds={k:read(run/k/'inputs.json') for k in modes}
records=[]; mapping={}; counters={}
for mode,world in worlds.items():
    assert world['meta']['schedule']==base['schedule']
    for i,row in enumerate(world['rows']):
        mapping[mode,i]=len(records)
        records.append(row)
print('Trainer on',device,'cases',len(records),flush=True)
S,A,K=182,17,33
obs=torch.tensor([r['obs']['state'] for r in records],device=device)
opt=torch.zeros(len(records),K,A)
legal=torch.zeros(len(records),K,dtype=torch.bool)
for i,row in enumerate(records):
    actions=row['obs']['actions']
    opt[i,:len(actions)]=torch.tensor(actions)
    legal[i,:len(actions)]=True
opt,legal=opt.to(device),legal.to(device)

# Keep linked cases in the same episode. Training and validation target times
# are disjoint and no validation participant is used as a training subject.
held={j for r in records if r['t']>=cfg['validationStart'] for j in r['ids']}
def episodes(mode,val):
    groups={}
    for i,row in enumerate(worlds[mode]['rows']):
        if val != (row['t']>=cfg['validationStart']):continue
        if not val and held.intersection(row['ids']):continue
        a,b=row['ids']
        linked=groups.get(a,set())|groups.get(b,set())|{i}
        for j in linked:
            for plane in worlds[mode]['rows'][j]['ids']:groups[plane]=linked
    components=sorted(set(tuple(sorted(g)) for g in groups.values()))
    return [list(g[i:i+16]) for g in components for i in range(0,len(g),16)]
train={m:episodes(m,False) for m in modes}
val={m:episodes(m,True) for m in modes}
counts={k:{m:sum(map(len,v)) for m,v in split.items()} for k,split in [('train',train),('validation',val)]}
print(counts,flush=True)
def draw(m):
    batches=[]
    size=0
    while size<cfg['batchPerMode']:
        g=random.choice(train[m])
        size+=len(g)
        batches.append(g)
    return batches
class Policy(nn.Module):
    def __init__(self):
        super().__init__()
        h,m=base['config']['widths']
        self.state=nn.Linear(S,h)
        self.hidden=nn.Linear(h+A,m)
        self.logit=nn.Linear(m,1)
        self.critic=nn.Sequential(nn.Linear(S,h),nn.Tanh(),nn.Linear(h,1))
        for key,weights in base['layers'].items():
            getattr(self,key).load_state_dict({k:torch.tensor(v) for k,v in weights.items()})
    def forward(self,ids):
        state=obs[ids]
        z=self.state(state).tanh()[:,None].expand(-1,K,-1)
        logits=self.logit(self.hidden(torch.cat((z,opt[ids]),-1)).tanh()).squeeze(-1)
        return Categorical(logits=logits.masked_fill(~legal[ids],-torch.inf)), self.critic(state).squeeze(-1)
net=Policy().to(device)
optimizer=torch.optim.Adam(net.parameters(),lr=cfg['lr'],eps=1e-5)
@torch.no_grad()
def rollout(groups,greedy=False):
    global seq
    ids=torch.tensor([mapping[m,i] for m in modes for group in groups[m] for i in group],device=device)
    dist,v=net(ids)
    act=dist.logits.argmax(-1) if greedy else dist.sample()
    actions=iter(act.tolist())
    for m in modes:
        send(m,dict(batches=[[[i,next(actions)] for i in group] for group in groups[m]]))
    rewards=[]; active=[]; boundaries=[]; summary={}
    for m in modes:
        data=read(run/m/f'response{seq}.json')
        counters[m]={k:data[k] for k in ('attempts','checks')}
        totals=Counter()
        for group,rows in zip(groups[m],data['steps']):
            assert len(group)==len(rows)
            for r,status in rows:
                rewards.append(float(r))
                active.append(status!='superseded')
                totals[status]+=1
                totals['cleared']+=max(0,r)
            boundaries.append(len(rewards))
        summary[m]=dict(totals)
    seq+=1
    assert len(rewards)==len(ids)
    if greedy:return summary
    # One reward per scoped conflict eliminated. Disfavor verifier rejections
    # and break clearance ties with delay and normalized maneuver size.
    feat=opt[ids,act]
    r=torch.tensor(rewards,device=device)
    r-=(r>0)*(.03*feat[:,9].clamp_max(1)+.06*feat[:,13].clamp_max(1))
    values=v.tolist()
    reward=r.tolist()
    adv=[0.]*len(reward)
    begin=0
    for end in boundaries:
        nxt=tail=0.
        for t in reversed(range(begin,end)):
            if not active[t]:continue
            delta=reward[t]+cfg['gamma']*nxt-values[t]
            adv[t]=tail=delta+cfg['gamma']*cfg['lam']*tail
            nxt=values[t]
        begin=end
    adv=torch.tensor(adv,device=device)
    mask=torch.tensor(active,device=device)
    batch=[t[mask] for t in (ids,act,dist.log_prob(act),v+adv,adv)]
    return batch,summary

history=[]; best=None; rank=(-1,); live=0; episodes_run=0
for step in range(cfg['updates']+1):
    if step:
        groups={m:draw(m) for m in modes}
        episodes_run+=sum(map(len,groups.values()))
        (ids,a,old,returns,adv),sample=rollout(groups)
        live+=len(ids)
        adv=(adv-adv.mean())/(adv.std(unbiased=False)+1e-8)
        for _ in range(cfg['epochs']):
            for ix in torch.randperm(len(ids),device=device).split(cfg['mini']):
                d,v=net(ids[ix])
                ratio=(d.log_prob(a[ix])-old[ix]).exp()
                obj=torch.minimum(ratio*adv[ix],ratio.clamp(1-cfg['clip'],1+cfg['clip'])*adv[ix])
                loss=-obj.mean()+.5*(v-returns[ix]).square().mean()-cfg['entropy']*d.entropy().mean()
                optimizer.zero_grad(set_to_none=True)
                loss.backward()
                nn.utils.clip_grad_norm_(net.parameters(),.5,error_if_nonfinite=True)
                optimizer.step()
    if step%5==0:
        results=rollout(val,True)
        score=(sum(r['cleared'] for r in results.values()),-sum(r.get('rejected',0) for r in results.values()))
        history.append(dict(update=step,score=score,outcomes=results))
        print('Validation',step,score,results,flush=True)
        if step and score>rank:
            best=copy.deepcopy(net.state_dict())
            chosen,rank=step,score
for m in modes:send(m,dict(stop=True))
net.load_state_dict(best)
layers={name:{k:t.detach().cpu().tolist() for k,t in getattr(net,name).state_dict().items()} for name in ('state','hidden','logit')}
out={k:base[k] for k in ('schema','stateDim','actionDim','schedule','encoder','actor')}
out.update(layers=layers,config=dict(cfg,widths=base['config']['widths']),update=chosen,
           parent=hashlib.sha256(initial.read_bytes()).hexdigest(),
           dataset=hashlib.sha256(b''.join((run/m/'inputs.json').read_bytes() for m in modes)).hexdigest())
model=json.dumps(out,separators=(',',':'),allow_nan=False).encode()
report=dict(model=hashlib.sha256(model).hexdigest(),parent=out['parent'],counts=counts,history=history,
            worlds={k:v['meta'] for k,v in worlds.items()},counters=counters,config=cfg,update=chosen,
            device=str(device),activeTrainingDecisions=live,episodes=episodes_run)
(run/'training.json').write_text(json.dumps(report,indent=2)+'\n')
(run/'model.tmp').write_bytes(model)
(run/'model.tmp').replace(run/'model.json')
print('Selected',chosen,rank,live,episodes_run,flush=True)
