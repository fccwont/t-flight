# convoy.py: flies the battle around the transport (native/src/convoy.rpp) against a simple pilot, without a window and without the game.
#   python tools/native/test/convoy.py                                  six battles for every level, one line each (half a minute with the build)
#   python tools/native/test/convoy.py "dodge 6 2 150 hits crossing" …  these battles: everything that happens, and a picture from above
#   words: plan (watch, cargo, nearest, away, dodge) · number of escorts · how many attack · seconds · hits or dry · behind or crossing · number of chance ·
#          full or short · slow (the pilot flies an A-10) or fast · 2:f15 (he calls two of them for help, native/src/support.rpp; 2:f15:20 = after 20 s)
#   --friends=2:f15  the usual battles, with them
#   --raid: the mission in which a transport of ours is protected (native/src/raid.rpp); words: plan (defend, idle, away) · level 1-3 · seconds ·
#           escorts at the beginning · number of chance · full or short · fast or slow · 2:f15:60 (calls two of them after 60 s)
#   --keep: without building again      --at=60:90 only these seconds in the picture and in the numbers
# The program is convoy.rpp + the few functions of combat.rpp that it needs + convoy.rpp of this folder (the pilot): native/test/build/convoy/
import io,math,os,shutil,subprocess,sys
sys.stdout.reconfigure(encoding='utf-8')
here=os.path.dirname(os.path.abspath(__file__)); root=here
while not os.path.isdir(os.path.join(root,'native','src')): root=os.path.dirname(root)
src=os.environ.get('SRC') or os.path.join(root,'native','src'); out=os.path.join(root,'native','test','build','convoy'); os.makedirs(out,exist_ok=True)
args=[a for a in sys.argv[1:] if not a.startswith('--')]; given={a.split('=')[0]:a.split('=')[-1] for a in sys.argv[1:] if a.startswith('--')}
name='raid' if '--raid' in given else 'convoy'; exe=os.path.join(out,f'try{name}.exe' if os.name=='nt' else f'try{name}')

def build():
    s=io.open(os.path.join(src,'combat.rpp'),encoding='utf-8',newline='').read()
    def part(a,b):
        i=s.index(a); return s[i:s.index(b,i)]
    o='pack convoy;\npack mx;\npriv final double G = 9.81;\n'
    o+=part('class V {','// Turned around')+part('priv V around(','class Weapon')+part('class Weapon {','priv final double SEEK')+part('class Body {','class Missile')+part('class Missile {','priv class Shell')
    o=o.replace('fleet.Plane plane; ','').replace(' fleet.Plane plane;','')
    def put(name,text): io.open(os.path.join(out,name),'w',encoding='utf-8',newline='').write(text)
    put('combat.rpp',o)
    put('dust.rpp','pack mx;\ndouble between(double a, double b) { return a + mx.chance() * (b - a); }\n')
    for f in ('convoy.rpp','raid.rpp','support.rpp','mx.rpp'): shutil.copy(os.path.join(src,f),os.path.join(out,f))
    shutil.copy(os.path.join(here,f'{name}.rpp'),os.path.join(out,f'try{name}.rpp'))
    shutil.copy(os.path.join(root,'native','rain.toml'),os.path.join(out,'rain.toml'))
    if os.path.exists(exe): os.remove(exe)
    env=dict(os.environ)
    own=os.path.join(root,'_dbg','rpp')
    if os.path.isdir(os.path.join(own,'bin')):
        env.update(RAINPACK_HOME=os.path.join(own,'home'),RAINPACK_NO_PATH='1',RAINPACK_NO_CODE='1')
        env['PATH']=os.path.join(own,'bin')+os.pathsep+os.path.join(own,'gcc','mingw64','bin')+os.pathsep+env['PATH']
    r=subprocess.run([shutil.which('rainpack',path=env['PATH']) or 'rainpack','build',f'try{name}.rpp'],cwd=out,env=env,capture_output=True,encoding='utf-8',errors='replace')
    if not os.path.exists(exe): sys.exit((r.stdout+r.stderr)[-3000:])

C={'me':(20,90,220),'cargo':(0,0,0),'seat':(150,150,150),'hunt':(220,30,30),'flank':(240,150,20),'drag':(190,30,190),'screen':(20,150,80),'home':(120,80,40),'leave':(180,200,220),'duel':(120,60,200)}
for i in range(1,5): C[f'friend{i}']=(0,170,220)
def read(text):
    D=[]
    for l in text.splitlines():
        w=l.split()
        if not w or w[0]=='#' or len(w)<10: continue
        v=w[2:]; D.append((float(w[0]),w[1],[(float(v[i]),float(v[i+1]),float(v[i+2]),v[i+3],float(v[i+4]),float(v[i+5]),float(v[i+6])) for i in range(0,len(v),7)]))
    if '--at' in given:
        a,b=map(float,given['--at'].split(':')); D=[d for d in D if a<=d[0]<=b]
    return D
def draw(D,to):
    try: from PIL import Image,ImageDraw
    except ImportError: return print('no picture: Pillow is not installed')
    xs=[a[0] for d in D for a in d[2]]; zs=[a[1] for d in D for a in d[2]]
    S=1400; x0,z0=min(xs),min(zs); k=max(max(xs)-x0,max(zs)-z0,100)*1.05/S
    im=Image.new('RGB',(S,S),(250,250,247)); g=ImageDraw.Draw(im); P=lambda a:((a[0]-x0)/k+10,(a[1]-z0)/k+10)
    for a,b in zip(D,D[1:]):
        for p,q in zip(a[2],b[2]):
            if p[4]>0: g.line([P(p),P(q)],fill=C[q[3]],width=3 if q[3] in('me','cargo') else 1)
    for d in D[::20]:
        for i,p in enumerate(d[2]):
            if p[4]<=0: continue
            x,y=P(p); g.ellipse([x-3,y-3,x+3,y+3],fill=C[p[3]])
            if i==0: g.text((x+5,y-5),f'{d[0]:.0f}',fill=C['me'])
    g.line([(20,S-20),(20+5000/k,S-20)],fill=0); g.text((22,S-36),'5 km',fill=0)
    for i,(n,c) in enumerate(C.items()): g.text((S-80,10+14*i),n,fill=c)
    im.save(to)
def numbers(D):
    angle=[]; seen={}
    for t,p,a in D:
        if p!='fight': continue
        me=a[0]; h=[x for x in a[1:] if x[4]>0 and x[3] in('hunt','flank','drag')]; seen[len(h)]=seen.get(len(h),0)+1
        near=[math.atan2(x[0]-me[0],x[1]-me[1]) for x in h if math.dist(x[:3],me[:3])<6000]
        if len(near)>1: angle.append(abs((near[0]-near[1]+math.pi)%(2*math.pi)-math.pi))
    n=sum(seen.values()) or 1
    return 'attacking at once: '+', '.join(f'{k} ({100*v/n:.0f} %)' for k,v in sorted(seen.items()))+(f'; angle between the first two: {math.degrees(sum(angle)/len(angle)):.0f} degrees' if angle else '')

if '--keep' not in given: build()
def fly(words,brief=False):
    w=words.split()
    if name=='raid': return subprocess.Popen([exe,*(w+['defend','2','400','2','0','short' if brief else 'full'][len(w):])],stdout=subprocess.PIPE)
    w+=['cargo','6','2','150','dry','behind','0','short' if brief else 'full','fast'][len(w):]
    if '--friends' in given: w=w[:9]+[given['--friends']]
    return subprocess.Popen([exe,*w],stdout=subprocess.PIPE)
if args:
    for i,(a,p) in enumerate([(a,fly(a)) for a in args]):
        text=p.communicate()[0].decode('utf-8','replace'); D=read(text); to=os.path.join(out,f'{i+1}.png')
        print(f'== {a}'); print('\n'.join(l for l in text.splitlines() if l.startswith('#'))); print(numbers(D))
        if D: draw(D,to); print(to)
elif name=='raid':
    for a in ('away 2 400 0','idle 2 400 2','defend 1 400 2','defend 2 400 2','defend 3 400 2'):
        for p in [fly(f'{a} {37*k} short',True) for k in range(1,7)]: print(p.communicate()[0].decode('utf-8','replace').strip())
else:
    for a,b in (('dodge 4 1 150 hits crossing',''),('dodge 6 2 150 hits crossing',''),('dodge 6 2 150 hits behind',''),('dodge 6 3 150 hits crossing',''),('dodge 3 2 150 hits crossing',' slow')):
        for p in [fly(f'{a} {37*k} short{b}',True) for k in range(1,7)]: print(p.communicate()[0].decode('utf-8','replace').strip())
