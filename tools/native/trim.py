# trim.py <id> …: clears the unused parts of the big picture sheets in the raw recordings native/data/frames/ac_<id>.tfc (before pack.rpp).
# The sheets of 4096 points that tools/gltf/ac2glb.mjs puts together hold whole pictures of which a cockpit often uses a corner. Everything that no
# triangle touches gets one even colour per field of 64 points: it looks the same, but takes next to nothing in the zip (777: 8 MB less per aircraft).
# Left alone are sheets that are read in another way than by the plain coordinates of the model (moved figures, patterns). DRY=1 only shows the numbers.
import struct,sys,os
import numpy as np
from PIL import Image,ImageDraw,ImageFilter
COMP={0x1406:('<f4',1),0x1400:('i1',127),0x1401:('u1',255),0x1402:('<i2',32767),0x1403:('<u2',65535)}
PLAIN={'map','emissiveMap','alphaMap','roughnessMap','metalnessMap','normalMap','aoMap','bumpMap','specularIntensityMap'}
WORLD=('envMap','dfgLUT','uWeather','directionalShadow','spotShadow','pointShadow')    # (these the game fills itself; what was bound there in the recording is left over from before)
def text(d,p):
    n=struct.unpack_from('<I',d,p)[0]; return d[p+4:p+4+n].decode('utf8','replace'), p+4+((n+3)//4)*4
def trim(path,dry=False):
    size=os.path.getsize(path); at=0; progs=[None]; cmds=[]; bufs=[None]; vaos=[None]; tex=[None]; data={}; f=open(path,'rb' if dry else 'r+b')
    while at<size:
        f.seek(at); h=f.read(8); t=h[:4].decode('latin1'); k=struct.unpack('<I',h[4:])[0]
        if t=='PROG':
            d=f.read(k*4); u,a=struct.unpack_from('<II',d,4); vs,q=text(d,12); fs,q=text(d,q); A={}; U=[]
            for i in range(a): loc=struct.unpack_from('<I',d,q)[0]; s,q=text(d,q+4); A[s]=loc
            for i in range(u): s,q=text(d,q); U.append(s)
            kinds={w[2].rstrip(';').split('[')[0]:w[1] for w in (l.split() for l in (vs+'\n'+fs).splitlines()) if len(w)>2 and w[0]=='uniform'}
            progs.append((U,A,[i for i,s in enumerate(U) if 'sampler' in kinds.get(s.split('[')[0],'')]))
        elif t=='PIC ': d=f.read(k*4); nm,q=text(d,0); cmds.append(struct.unpack_from('<%dI'%(k-q//4),d,q))
        elif t=='BUF ': bufs.append((at+16,struct.unpack('<2I',f.read(8))[1]))
        elif t=='VAO ': vaos.append(struct.unpack('<%dI'%k,f.read(k*4)))
        elif t in('TEX ','TEXW'): tex.append(struct.unpack('<%dI'%min(k,20),f.read(min(k,20)*4)))
        elif t=='TEXD': w=struct.unpack('<2I',f.read(8)); data.setdefault(w[0],(at+16,k*4-8))
        at+=8+k*4
    big={i for i,h in enumerate(tex) if h and len(h)>=18 and max(h[3],h[4])>=4096 and min(h[3],h[4])>=1024 and h[16]==0x1908 and h[17]==0x1401 and data.get(i,(0,0))[1]==h[3]*h[4]*4}
    masks={i:Image.new('L',(tex[i][3]//4,tex[i][4]//4)) for i in big}; pens={i:ImageDraw.Draw(m) for i,m in masks.items()}; odd={}; buf={}; seen=set(); tris=dict.fromkeys(big,0)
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
    for w in cmds:
        i=prog=vao=unit=0; flat={}; val={}
        while i<len(w):
            op,n=w[i],w[i+1]; a=w[i+2:i+2+n]; i+=2+n
            if op==1: prog=a[0]
            elif op==2: vao=a[0]
            elif op==3: unit=a[0]
            elif op==4 and a[0]==0xDE1: flat[unit]=a[1]
            elif op==5: val[(prog,a[0])]=a[3:]
            if op not in(6,7,8,9,10,41): continue
            U,A,S=progs[prog]
            for s in S:
                v=val.get((prog,s)); i2=flat.get(v[0],0) if v else 0
                if i2 not in big or i2 in odd: continue
                name=U[s].split('[')[0]
                if name.startswith(WORLD): continue
                M=val.get((prog,U.index(name+'Transform'))) if name+'Transform' in U else None; m=np.eye(3) if M is None else np.array(struct.unpack('<9f',struct.pack('<9I',*M[:9]))).reshape(3,3).T
                if name not in PLAIN or 'uv' not in A or abs(m-np.eye(3)).max()>1e-6 or op in(8,9): odd[i2]=name if name not in PLAIN else 'moved or copied'; continue
                key=(i2,vao,op,a[:4] if op in(6,7) else a);
                if key in seen: continue
                seen.add(key); el=vaos[vao][1]
                if op==7: ids=np.frombuffer(buffer(el),'<u2' if a[2]==0x1403 else '<u4',a[1],a[3])
                elif op==10: q=a[2]; ids=np.concatenate([np.frombuffer(buffer(el),'<u2' if a[1]==0x1403 else '<u4',a[3+j],a[3+q+j]) for j in range(q)]) if q else np.zeros(0,int)
                elif op==6: ids=np.arange(a[1],a[1]+a[2])
                else: q=a[1]; ids=np.concatenate([np.arange(a[2+j],a[2+j]+a[2+q+j]) for j in range(q)]) if q else np.zeros(0,int)
                ids=ids[:len(ids)//3*3].astype(np.int64)
                if not len(ids): continue
                T=attr(vao,A['uv'],2)
                if T is None: pens[i2].point((0,0),fill=255); continue                # (a part without coordinates reads the corner)
                uv=T[ids].reshape(-1,3,2); uv=np.unique(np.round(uv,6),axis=0); lo=uv.min(1); hi=uv.max(1)
                if (hi-lo).max()>1.001 or not np.isfinite(uv).all(): odd[i2]='repeated'; continue
                uv=uv-np.floor(lo+1e-5)[:,None,:]; W,H=masks[i2].size; p=uv*[W,H]; tris[i2]+=len(p)
                if p.max()>max(W,H)*1.001: odd[i2]='over the edge'; continue
                for t3 in p.reshape(-1,6).tolist(): pens[i2].polygon(t3,fill=255,outline=255)
    for i in sorted(big):
        W,H=tex[i][3:5]
        if i in odd or not tris[i]: print(f'  {i}: {W}x{H} left alone ({odd.get(i,"not drawn")})'); continue
        m=masks[i].filter(ImageFilter.MaxFilter(9)); use=np.asarray(m)>0                # (4 fields of 4 points more on every side: the smaller steps of the picture read there)
        print(f'  {i}: {W}x{H} {tris[i]} triangles use {100*use.mean():.0f} %')
        if dry: continue
        o,n=data[i]; B=64; hb,wb=H//B,W//B; f.seek(o); a=np.frombuffer(f.read(n),np.uint8).reshape(H,W,4).copy(); col=np.zeros((hb,wb,4),np.float32); has=np.zeros((hb,wb),bool)
        for y in range(hb):                                                              # a row of fields at a time (the whole sheet as numbers would take a gigabyte)
            u=use[y*B//4:(y+1)*B//4].repeat(4,0).repeat(4,1); c=u.reshape(B,wb,B).sum((0,2)); r=a[y*B:(y+1)*B].astype(np.float32)*u[...,None]
            col[y]=r.reshape(B,wb,B,4).sum((0,2))/np.maximum(c,1)[:,None]; has[y]=c>0
        s=np.zeros_like(col); k=np.zeros(has.shape,np.float32)                           # fields beside used ones take the colour of their neighbours (for the smaller steps of the picture), the others nothing at all
        for dy,dx in ((0,1),(0,-1),(1,0),(-1,0)): z=np.roll(has,(dy,dx),(0,1)); s+=np.roll(col,(dy,dx),(0,1))*z[...,None]; k+=z
        new=(k>0)&~has; col[new]=s[new]/k[new][:,None]
        col=np.round(col).astype(np.uint8)
        for y in range(hb): u=use[y*B//4:(y+1)*B//4].repeat(4,0).repeat(4,1); r=a[y*B:(y+1)*B]; e=np.broadcast_to(col[y].repeat(B,0),r.shape); r[~u]=e[~u]
        f.seek(o); f.write(a.tobytes())
    f.close()
if __name__=='__main__':
    frames=os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),'native','data','frames')
    for i in sys.argv[1:]: print(i,flush=True); trim(os.path.join(frames,f'ac_{i}.tfc'),bool(os.environ.get('DRY')))
