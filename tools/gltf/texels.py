# Where every texel of a material lies on the aircraft (for paints drawn as a side view, e.g. a320_aegean.py):
#   python -I tools/gltf/texels.py <file.glb> <material> <size> <folder/>   -> pos.npy (H, W, 3 float32, nan = nothing), nrm.npy, part.npy (index of the node)
import json, struct, sys, numpy as np
f, mat, size, out = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
b=open(f,'rb').read(); n=struct.unpack_from('<I',b,12)[0]; j=json.loads(b[20:20+n]); bo=20+n+8
T={5126:np.float32,5125:np.uint32,5123:np.uint16,5121:np.uint8,5122:np.int16,5120:np.int8}; C={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}
def acc(i):
    a=j['accessors'][i]; v=j['bufferViews'][a['bufferView']]; t=np.dtype(T[a['componentType']]); c=C[a['type']]; o=bo+v.get('byteOffset',0)+a.get('byteOffset',0); st=v.get('byteStride') or t.itemsize*c
    if st==t.itemsize*c: r=np.frombuffer(b,t,a['count']*c,o).reshape(-1,c)
    else: r=np.stack([np.frombuffer(b,t,c,o+k*st) for k in range(a['count'])])
    r=r.astype(np.float64) if t.kind=='f' or a.get('normalized') else r
    if a.get('normalized'): r=r/np.iinfo(t).max
    return r
def local(nd):
    if 'matrix' in nd: return np.array(nd['matrix'],float).reshape(4,4).T
    m=np.eye(4); x,y,z,w=nd.get('rotation',[0,0,0,1]); R=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
    m[:3,:3]=R*np.array(nd.get('scale',[1,1,1])); m[:3,3]=nd.get('translation',[0,0,0]); return m
W=[None]*len(j['nodes'])
def walk(i,p):
    W[i]=p@local(j['nodes'][i])
    for c in j['nodes'][i].get('children',[]): walk(c,W[i])
for r in j['scenes'][j.get('scene',0)]['nodes']: walk(r,np.eye(4))
P=np.full((size,size,3),np.nan,np.float32); N=np.zeros((size,size,3),np.float32); K=np.full((size,size),-1,np.int16); tot=0
for ni,nd in enumerate(j['nodes']):
    if 'mesh' not in nd: continue
    for p in j['meshes'][nd['mesh']]['primitives']:
        if j['materials'][p['material']]['name']!=mat or 'TEXCOORD_0' not in p['attributes']: continue
        V=acc(p['attributes']['POSITION'])@W[ni][:3,:3].T+W[ni][:3,3]; U=acc(p['attributes']['TEXCOORD_0'])*size; G=acc(p['attributes']['NORMAL'])@np.linalg.inv(W[ni][:3,:3]); I=acc(p['indices']).astype(int).reshape(-1,3); tot+=len(I)
        lo=V.min(0); hi=V.max(0); uu=U.min(0)/size; u2=U.max(0)/size
        print(ni,nd.get('name'),len(I),'x %.1f..%.1f y %.1f..%.1f z %.1f..%.1f'%(lo[0],hi[0],lo[1],hi[1],lo[2],hi[2]),'uv %.2f..%.2f %.2f..%.2f'%(uu[0],u2[0],uu[1],u2[1]))
        for t in I:
            a,c,d=U[t[0]],U[t[1]],U[t[2]]; x0=int(max(0,np.floor(min(a[0],c[0],d[0])-1))); x1=int(min(size-1,np.ceil(max(a[0],c[0],d[0])+1))); y0=int(max(0,np.floor(min(a[1],c[1],d[1])-1))); y1=int(min(size-1,np.ceil(max(a[1],c[1],d[1])+1)))
            if x1<x0 or y1<y0: continue
            den=(c[1]-d[1])*(a[0]-d[0])+(d[0]-c[0])*(a[1]-d[1])
            if abs(den)<1e-9: continue
            X,Y=np.meshgrid(np.arange(x0,x1+1)+0.5,np.arange(y0,y1+1)+0.5); l0=((c[1]-d[1])*(X-d[0])+(d[0]-c[0])*(Y-d[1]))/den; l1=((d[1]-a[1])*(X-d[0])+(a[0]-d[0])*(Y-d[1]))/den; l2=1-l0-l1
            e=1.2/max(1.0,np.sqrt(abs(den))); ok=(l0>=-e)&(l1>=-e)&(l2>=-e)
            if not ok.any(): continue
            inside=(l0>=0)&(l1>=0)&(l2>=0); old=K[y0:y1+1,x0:x1+1]; ok&=inside|(old<0)
            q=(l0[...,None]*V[t[0]]+l1[...,None]*V[t[1]]+l2[...,None]*V[t[2]]); g=(l0[...,None]*G[t[0]]+l1[...,None]*G[t[1]]+l2[...,None]*G[t[2]])
            P[y0:y1+1,x0:x1+1][ok]=q[ok]; N[y0:y1+1,x0:x1+1][ok]=g[ok]; old[ok]=ni
print(tot,'triangles'); np.save(out+'pos.npy',P); np.save(out+'nrm.npy',N); np.save(out+'part.npy',K)
