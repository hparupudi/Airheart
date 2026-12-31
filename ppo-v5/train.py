"""Shared actor, centralized value function and joint clipped PPO on Airheart sectors."""
from pathlib import Path
from contextlib import ExitStack
import hashlib, json, math, random, subprocess, sys, time
import torch
from torch import nn
from torch.distributions import Categorical

here=Path(__file__).resolve().parent
graph=Path(sys.argv[1]).resolve()
out=Path(sys.argv[2]).resolve()
out.mkdir(parents=True,exist_ok=False)
cfg=dict(seed=113025,updates=32,epochs=4,mini=128,lr=.0015,gamma=.99,lam=.92,clip=.18,
         entropy=.012,seconds=1800,tick=15,forecast=600,state=224,action=16,widths=[48,48])
device=torch.device('cuda' if torch.cuda.is_available() else 'cpu')
torch.set_num_threads(3)
random.seed(cfg['seed'])
torch.manual_seed(cfg['seed'])
class MAPPO(nn.Module):
    def __init__(self):
        super().__init__()
        self.state=nn.Linear(224,48)
        self.hidden=nn.Linear(64,48)
        self.head=nn.Linear(48,1)
        self.value=nn.Sequential(nn.Linear(452,96),nn.Tanh(),nn.Linear(96,1))
    def forward(self,x,a,valid,global_state):
        z=self.state(x).tanh().unsqueeze(-2).expand(-1,-1,a.shape[2],-1)
        logits=self.head(self.hidden(torch.cat([z,a],-1)).tanh()).squeeze(-1)
        dist=Categorical(logits=logits.masked_fill(~valid,-torch.inf))
        value=self.value(torch.cat([x.flatten(1),global_state],-1)).squeeze(-1)
        return dist,value

net=MAPPO().to(device)
optimizer=torch.optim.Adam(net.parameters(),lr=cfg['lr'],eps=1e-5)
def weights():
    return {name:{k:v.detach().cpu().tolist() for k,v in getattr(net,name).state_dict().items()}
            for name in ['state','hidden','head']}
modes=['standardized','context']
def receive(p):
    line=p.stdout.readline()
    if not line:raise RuntimeError('Airheart exited, see worker stderr')
    return json.loads(line)
def send(p,obj):
    p.stdin.write(json.dumps(obj,separators=(',',':'),allow_nan=False)+'\n')
    p.stdin.flush()
def collect(start,step,validation=False):
    layers=weights()
    for i,p in enumerate(workers):
        send(p,dict(start=start,end=start+cfg['seconds'],layers=layers,
                    seed=0 if validation else cfg['seed']+step*100+i))
    return [receive(p) for p in workers]
def optimize(outputs):
    rows=[r for o in outputs for r in o['rows']]
    if len(rows)<2:return None  # Keep quiet periods in coverage and skip the gradient.
    ds=[r['decisions'] for r in rows]
    x=torch.tensor([[d['state'] for d in pair] for pair in ds],device=device)
    g=torch.tensor([r['global'] for r in rows],device=device)
    acts=torch.tensor([[d['a'] for d in pair] for pair in ds],device=device)
    old=torch.tensor([[d['logp'] for d in pair] for pair in ds],device=device).sum(-1)
    k=max(len(d['actions']) for pair in ds for d in pair)
    a=torch.zeros(len(rows),2,k,16)
    mask=torch.zeros(len(rows),2,k,dtype=torch.bool)
    for i,pair in enumerate(ds):
        for j,d in enumerate(pair):
            n=len(d['actions'])
            a[i,j,:n]=torch.tensor(d['actions'])
            mask[i,j,:n]=True
    a,mask=a.to(device),mask.to(device)
    with torch.no_grad():
        dist,v=net(x,a,mask,g)
        err=(dist.log_prob(acts).sum(-1)-old).abs().max().item()
        assert err<.0001,err
        values=v.tolist()
        # The first owner initiates a joint transition. Its teammate's
        # conditional action shares that transition's reward and advantage.
        adv=[0.]*len(rows)
        offset=0
        for o in outputs:
            last={}
            for j in reversed(range(len(o['rows']))):
                r=o['rows'][j]
                i=offset+j
                owner=r['owners'][0]
                tail=0.
                if owner in last:
                    h=last[owner]
                    ticks=max(1,(rows[h]['now']-r['now'])//15)
                    tail=cfg['gamma']**ticks*(values[h]+cfg['lam']**ticks*adv[h])
                adv[i]=r['reward']+tail-values[i]
                last[owner]=i
            offset+=len(o['rows'])
        adv=torch.tensor(adv,device=device)
        target=adv+v
        adv=(adv-adv.mean())/(adv.std(unbiased=False)+1e-8)
    for _ in range(cfg['epochs']):
        for ix in torch.randperm(len(rows),device=device).split(cfg['mini']):
            d,val=net(x[ix],a[ix],mask[ix],g[ix])
            ratio=(d.log_prob(acts[ix]).sum(-1)-old[ix]).exp()
            obj=torch.minimum(adv[ix]*ratio,adv[ix]*ratio.clamp(1-cfg['clip'],1+cfg['clip']))
            loss=-obj.mean()+.5*(val-target[ix]).square().mean()-cfg['entropy']*d.entropy().sum(-1).mean()
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            nn.utils.clip_grad_norm_(net.parameters(),.5,error_if_nonfinite=True)
            optimizer.step()
    return err
def stop(p):
    if p.poll() is None:
        try:
            send(p,dict(stop=True))
            p.stdin.close()
            p.wait(timeout=10)
        except (BrokenPipeError,subprocess.TimeoutExpired):p.terminate()
history=[]
started=time.monotonic()
print('Device',device,flush=True)
with ExitStack() as stack:
    workers=[]
    for i,mode in enumerate(modes):
        p=subprocess.Popen(['node','--max-old-space-size=7200',here/'worker.mjs',mode,graph,str(240501+i)],
                           stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
        workers.append(p)
        stack.callback(stop,p)
    worlds=[receive(p) for p in workers]
    print(worlds,flush=True)
    train_times=list(range(4*3600,20*3600,1800))
    random.shuffle(train_times)
    best=None
    for step in range(1,cfg['updates']+1):
        start=train_times[step-1]
        batch=collect(start,step)
        err=optimize(batch)
        stats=[o['stats'] for o in batch]
        entry=dict(update=step,start=start,rollouts=stats,logpError=err)
        history.append(entry)
        print(step,start,[(s['decisions'],s['accepted'],s['dual']) for s in stats],round(time.monotonic()-started,1),flush=True)
        if step%8==0 or step==1:
            val=collect(21*3600,step,True)
            score=sum(r['reward'] for o in val for r in o['rows'])
            entry.update(validation=[o['stats'] for o in val],score=score)
            print('validation',score,flush=True)
            if best is None or score>best:
                best=score
                actor=dict(schema='airheart-sector-joint-v1',update=step,config=cfg,layers=weights(),
                   encoder=hashlib.sha256((here/'policy.mjs').read_bytes()).hexdigest())
        (out/'progress.json').write_text(json.dumps(history,indent=2))
    model=json.dumps(actor,separators=(',',':'),allow_nan=False).encode()
    report=dict(model=hashlib.sha256(model).hexdigest(),update=actor['update'],worlds=worlds,
                config=cfg,device=str(device),history=history)
    (out/'training.json').write_text(json.dumps(report,indent=2)+'\n')
    (out/'model.json').write_bytes(model)
    print('Selected',actor['update'],flush=True)
