# soft.py <id> … | all: writes native/data/aircraft/soft.txt, the labels and thin lines of the cockpits (from the raw recordings native/data/frames/ac_<id>.tfc).
# A cut-out sheet shows a point or it does not: thin letters fall apart into dots. The game mixes the parts named here with what they lie on (frame.rpp,
# soften()). Taken are the sheets of which much is only partly there, seen from about 80 cm. To be run again after a new recording. N=20 shows the numbers.
import struct,sys,os,collections
import numpy as np
def text(d,p):
    n=struct.unpack_from('<I',d,p)[0]; return d[p+4:p+4+n].decode('utf8','replace'), p+4+((n+3)//4)*4
COMP={0x1406:('<f4',1),0x1400:('i1',127),0x1401:('u1',255),0x1402:('<i2',32767),0x1403:('<u2',65535)}
def run(path):
    size=os.path.getsize(path); at=0; progs=[None]; mats=[]; nodes=[]; cmds=[]; names=[]; bufs=[None]; vaos=[None]; tex=[None]; data={}
    f=open(path,'rb')
    while at<size:
        f.seek(at); h=f.read(8); t=h[:4].decode('latin1'); k=struct.unpack('<I',h[4:])[0]
        if t=='PROG':
            d=f.read(k*4); u,a=struct.unpack_from('<II',d,4); vs,q=text(d,12); fs,q=text(d,q); A={};U=[]
            for i in range(a): loc=struct.unpack_from('<I',d,q)[0]; s,q=text(d,q+4); A[s]=loc
            for i in range(u): s,q=text(d,q); U.append(s)
            progs.append((U,A))
        elif t=='MATS':
            d=f.read(k*4); n=struct.unpack_from('<I',d)[0]; q=4
            for i in range(n): a,q=text(d,q); b,q=text(d,q); mats.append((a+' '+b).strip())
        elif t=='SCEN':
            d=f.read(k*4); n=struct.unpack_from('<I',d)[0]; q=4
            for i in range(n): q+=8+256+16; a,q=text(d,q); b,q=text(d,q); nodes.append(b.strip())
        elif t=='PIC ': d=f.read(k*4); nm,q=text(d,0); cmds.append(struct.unpack_from('<%dI'%(k-q//4),d,q)); names.append(nm)
        elif t=='BUF ': bufs.append((at+16,struct.unpack('<2I',f.read(8))[1]))
        elif t=='VAO ': vaos.append(struct.unpack('<%dI'%k,f.read(k*4)))
        elif t in('TEX ','TEXW'): tex.append(struct.unpack('<%dI'%min(k,20),f.read(min(k,20)*4)))
        elif t=='TEXD': w=struct.unpack('<2I',f.read(8)); data.setdefault(w[0],at+16)
        at+=8+k*4
    buf={}
    def buffer(i):
        if i not in buf: f.seek(bufs[i][0]); buf[i]=f.read(bufs[i][1])
        return buf[i]
    def attr(v,loc,n):
        w=vaos[v]
        for i in range(w[2]):
            a=w[3+i*9:12+i*9]
            if a[0]!=loc: continue
            ty,by=COMP[a[2]]; b=buffer(a[8]); st=a[5] or a[1]*np.dtype(ty).itemsize; c=(len(b)-a[6]-a[1]*np.dtype(ty).itemsize)//st+1
            o=np.ndarray((c,a[1]),ty,b,a[6],(st,np.dtype(ty).itemsize)).astype(np.float32); return o/by if a[3] else o
    alpha={}
    def levels(i):
        if i in alpha: return alpha[i]
        h=tex[i]; r=None
        if len(h)>=18 and i in data and h[16]==0x1908 and h[17]==0x1401:
            f.seek(data[i]); a=np.frombuffer(f.read(h[3]*h[4]*4),np.uint8).reshape(h[4],h[3],4)[:,:,3].astype(np.float32)/255; r=[a]
            while min(a.shape)>1 and len(r)<9:
                a=a[:a.shape[0]//2*2,:a.shape[1]//2*2]; a=(a[::2,::2]+a[1::2,::2]+a[::2,1::2]+a[1::2,1::2])/4; r.append(a)
        alpha[i]=r; return r
    out=collections.OrderedDict(); rng=np.random.default_rng(1)
    for ci,w in enumerate(cmds):
        if names[ci]!='inside': continue
        i=0; prog=0; vao=0; unit=0; flat={}; val={}; cur=(0,0,0); blend=0
        while i<len(w):
            op,n=w[i],w[i+1]; a=w[i+2:i+2+n]; i+=2+n
            if op==1: prog=a[0]
            elif op==2: vao=a[0]
            elif op==3: unit=a[0]
            elif op==4 and a[0]==0xDE1: flat[unit]=a[1]
            elif op==5: val[(prog,a[0])]=a[3:]
            elif op==11 and a[0]==0xBE2: blend=1
            elif op==12 and a[0]==0xBE2: blend=0
            elif op==43: cur=a[:3]
            if op not in(6,7,8,9,10,41) or blend: continue
            U,A=progs[prog]
            if 'alphaTest' not in U or 'normal' not in A or 'uv' not in A or 'map' not in U: continue
            v=val.get((prog,U.index('map')))
            if v is None: continue
            L=levels(flat.get(v[0],0)) if flat.get(v[0],0) else None
            el=vaos[vao][1]
            if op==7: ids=np.frombuffer(buffer(el),'<u2' if a[2]==0x1403 else '<u4',a[1],a[3])
            elif op==10:
                m=a[2]; ids=np.concatenate([np.frombuffer(buffer(el),'<u2' if a[1]==0x1403 else '<u4',a[3+j],a[3+m+j]) for j in range(m)]) if m else np.zeros(0,int)
            elif op==6: ids=np.arange(a[1],a[1]+a[2])
            elif op==41: m=a[1]; ids=np.concatenate([np.arange(a[2+j],a[2+j]+a[2+m+j]) for j in range(m)]) if m else np.zeros(0,int)
            else: ids=np.zeros(0,int)
            ids=ids[:len(ids)//3*3].astype(np.int64); mat=mats[cur[2]] if cur[2]<len(mats) else '?'; nd=nodes[cur[0]] if cur[0]<len(nodes) else '?'
            share=area=0.0
            if L is not None and len(ids):
                P=attr(vao,A['position'],3); T=attr(vao,A['uv'],2); M=val.get((prog,U.index('mapTransform'))) if 'mapTransform' in U else None
                p=P[ids].reshape(-1,3,P.shape[1])[:,:,:3]; uv=T[ids].reshape(-1,3,2)
                if M is not None: m=np.array(struct.unpack('<9f',struct.pack('<9I',*M[:9]))).reshape(3,3).T; uv=uv@m[:2,:2].T+m[:2,2]
                ar=np.linalg.norm(np.cross(p[:,1]-p[:,0],p[:,2]-p[:,0]),axis=1)/2
                h0,w0=L[0].shape; d1=uv[:,1]-uv[:,0]; d2=uv[:,2]-uv[:,0]; tx=abs(d1[:,0]*d2[:,1]-d1[:,1]*d2[:,0])/2*h0*w0
                good=(ar>1e-9)&np.isfinite(tx); ar,tx,uv=ar[good],tx[good],uv[good]
                if len(ar):
                    lev=np.clip(np.round(np.log2(np.maximum(1e-3*np.sqrt(tx/ar),1e-3))),0,len(L)-1).astype(int)   # a point of the window = about a millimetre
                    full=part=0.0
                    for s in range(12):
                        r=rng.random((len(ar),2)); fl=r.sum(1)>1; r[fl]=1-r[fl]; q=uv[:,0]+(uv[:,1]-uv[:,0])*r[:,:1]+(uv[:,2]-uv[:,0])*r[:,1:]
                        for le in np.unique(lev):
                            z=lev==le; Q=L[le]; x=(np.floor(q[z,0]*Q.shape[1]).astype(int))%Q.shape[1]; y=(np.floor(q[z,1]*Q.shape[0]).astype(int))%Q.shape[0]; al=Q[y,x]; g=ar[z]/12
                            part+=g[(al>.06)&(al<.92)].sum(); full+=g[al>=.92].sum()
                    area=part*1e4; share=part/max(part+full,1e-12)
            key=(mat,nd); o=out.setdefault(key,[0,0,0.0,0.0,0.0]); o[0]+=1; o[1]+=len(ids)//3; o[2]=max(o[2],share); o[3]+=area; o[4]+=0
    f.close(); return out
def wanted(v):
    draws,tri,share,area,_=v
    return area>=.15 and (share>=.04 or share>=.01 and area/max(tri,1)>=.002)
if __name__=='__main__':
    root=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))); frames=os.path.join(root,'native','data','frames'); out=os.path.join(root,'native','data','aircraft','soft.txt')
    ids=sys.argv[1:]
    if ids==['all']: ids=sorted(f[3:-4] for f in os.listdir(frames) if f.startswith('ac_') and f.endswith('.tfc'))
    lines=open(out,encoding='utf-8').read().splitlines() if os.path.exists(out) else []
    for i in ids:
        o=run(os.path.join(frames,f'ac_{i}.tfc')); mine=[f'{i}|{m}|{nd}' for (m,nd),v in o.items() if wanted(v)]; lines=[l for l in lines if not l.startswith(i+'|')]+mine
        print(i,len(mine),'of',len(o),flush=True)
        for (m,nd),v in sorted(o.items(),key=lambda z:-z[1][3])[:int(os.environ.get('N','0'))]: print(f'   {"*" if wanted(v) else " "} partly {100*v[2]:5.1f} %  {v[3]:9.1f} cm2  {v[1]:6d} tri {v[0]:3d} draws  {m} | {nd}')
    open(out,'w',encoding='utf-8',newline='').write('\n'.join(sorted(lines))+'\n')
