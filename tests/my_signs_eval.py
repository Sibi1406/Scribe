"""How "My signs" was chosen and calibrated (word list, one taught clip, unknown signs), clips cut perfectly at 10 fps.
Usage: python tests/my_signs_eval.py <fingerprints.json from my_signs_fingerprints.mjs>"""
import json,sys,numpy as np,collections
rng=np.random.default_rng(0)
d=json.load(open(sys.argv[1])); lab=d['labels']; L={v:int(k) for k,v in lab.items()} if isinstance(lab,dict) else {v:i for i,v in enumerate(lab)}
C=d['out']; V='abcde'
E=np.array([[c['views'][v]['e'] for v in V] for c in C]); Q=np.array([[c['views'][v]['q'] for v in V] for c in C])
y=np.array([L[c['sign']] for c in C]); per=np.array([c['person'] for c in C])
print('base 250-way view a',(Q[:,0].argmax(1)==y).mean())
N=lambda x:x/np.linalg.norm(x,axis=-1,keepdims=True)
def trial(p,K):
    idx=np.where(per==p)[0]; g=collections.defaultdict(list)
    for i in idx: g[y[i]].append(i)
    ok=[s for s in g if len(g[s])>=2]
    voc=rng.choice(ok,min(K,len(ok)),replace=False)
    en,te=[],[]
    for s in voc:
        z=rng.permutation(g[s]); en.append(z[0]); te+=list(z[1:])
    oov=[i for i in idx if y[i] not in voc]
    return voc,np.array(en),np.array(te),np.array(oov)
def scores(i,voc,en,lam,T):
    q=np.log(Q[i,0][:,voc]+1e-6)
    P=N(N(E[en]).mean(1)); s=N(E[i,0])@P.T
    return lam*q+s/T
people=sorted(set(per))
for K in (10,20):
  tr={p:[trial(p,K) for _ in range(60)] for p in people}
  def acc(f,ps=people): return np.mean([np.mean([ (t[0][f(t).argmax(1)]==y[t[2]]).mean() for t in tr[p]]) for p in ps])
  print(f'\nvocab {K}: all250',round(np.mean([np.mean([(Q[t[2],0].argmax(1)==y[t[2]]).mean() for t in tr[p]]) for p in people]),3),
   'only-my-words',round(acc(lambda t:np.log(Q[t[2],0][:,t[0]]+1e-9)),3),'taught 1 clip only',round(acc(lambda t:scores(t[2],t[0],t[1],0,1)),3))
  grid=[(l,T) for l in (0.1,.25,.5,1) for T in (.03,.05,.1,.2)]
  # leave-one-person-out choice of the mix
  r=[]
  for p in people:
    o=[a for a in people if a!=p]; b=max(grid,key=lambda g:acc(lambda t:scores(t[2],t[0],t[1],*g),o)); r.append((b,round(acc(lambda t:scores(t[2],t[0],t[1],*b),[p]),3), round(acc(lambda t:np.log(Q[t[2],0][:,t[0]]+1e-9),[p]),3)))
  print('mix, setting chosen on other 3 people:',r,'mean',np.mean([x[1] for x in r]))
print('\n--- unknown signs (not in my list): how many slip through vs how many of my signs are shown right')
def sm(x): x=x-x.max(1,keepdims=True); x=np.exp(x); return x/x.sum(1,keepdims=True)
for K in (10,20):
  tr=[trial(p,K) for p in people for _ in range(60)]
  sig={}
  for name in ['base conf (today)','list mass','list mass*conf','cos','taught mix max','cos+logmass']:
    a,ok,b=[],[],[]
    for voc,en,te,oov in tr:
      def f(i):
        q=Q[i,0][:,voc]; P=N(N(E[en]).mean(1)); c=N(E[i,0])@P.T; s=.5*np.log(q+1e-6)+c/.2; best=s.argmax(1); r=np.arange(len(i)); full=Q[i,0]
        if name=='base conf (today)': return full.max(1)*np.isin(full.argmax(1),voc), voc[q.argmax(1)]
        m=q.sum(1); cf=sm(s)[r,best]
        v={'list mass':m,'list mass*conf':m*cf,'cos':c[r,best],'taught mix max':s[r,best],'cos+logmass':c[r,best]/.2+.5*np.log(m+1e-6)}[name]
        return v,voc[best]
      v,w=f(te); a+=list(v); ok+=list(w==y[te]); b+=list(f(oov)[0])
    a,ok,b=map(np.array,(a,ok,b)); out=[]
    for fa in (.02,.05,.1,.2):
      t=np.quantile(b,1-fa); out.append(f'{fa:.0%}->{((a>t)&ok).mean():.0%} right/{((a>t)&~ok).mean():.0%} wrong (t={t:.2f})')
    print(K,name,out)
print('\n--- calibration: sure = sigmoid(a*score+b), fitted on right-vs-(unknown or wrong), equal weight')
def fit(x,t):
    a,b=1.,0.; w=np.where(t,.5/t.mean(),.5/(1-t.mean()))
    for _ in range(20000):
        p=1/(1+np.exp(-(a*x+b))); g=(p-t)*w; a-=.05*(g*x).mean(); b-=.05*g.mean()
    return a,b
def sets(K,kind,ps):
    X,T=[],[]
    for voc,en,te,oov in [trial(p,K) for p in ps for _ in range(40)]:
        for i,known in ((te,1),(oov,0)):
            q=Q[i,0][:,voc]; r=np.arange(len(i))
            if kind=='taught': P=N(N(E[en]).mean(1)); s=.5*np.log(q+1e-6)+(N(E[i,0])@P.T)/.2
            else: s=np.log(q+1e-6)
            best=s.argmax(1); X+=list(s[r,best]); T+=list(((voc[best]==y[i]) if known else np.zeros(len(i),bool)))
    return np.array(X),np.array(T)
for kind in ('taught','list'):
    res=[]
    for p in people:
        x,t=sets(15,kind,[o for o in people if o!=p]); a,b=fit(x,t)
        x2,t2=sets(15,kind,[p]); pr=1/(1+np.exp(-(a*x2+b))); res.append((round(a,2),round(b,2),'right kept',round((pr[t2]>.5).mean(),2),'bad let in',round((pr[~t2]>.5).mean(),3)))
    x,t=sets(15,kind,people); print(kind,'all',np.round(fit(x,t),2),'held-out person:',res)
