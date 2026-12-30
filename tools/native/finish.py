# finish.py <built exe> <finished exe>: copies the program, gives it the game's icon and takes the black text window away
import sys,shutil,struct,ctypes,os
from ctypes import wintypes as w
src,out=sys.argv[1:3]; ico=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../app/Launcher/app.ico')
os.makedirs(os.path.dirname(os.path.abspath(out)),exist_ok=True); shutil.copyfile(src,out)
k=ctypes.WinDLL('kernel32',use_last_error=True)
k.BeginUpdateResourceW.restype=w.HANDLE; k.BeginUpdateResourceW.argtypes=[w.LPCWSTR,w.BOOL]
k.UpdateResourceW.argtypes=[w.HANDLE,ctypes.c_void_p,ctypes.c_void_p,w.WORD,ctypes.c_char_p,w.DWORD]; k.EndUpdateResourceW.argtypes=[w.HANDLE,w.BOOL]
d=open(ico,'rb').read(); n=struct.unpack_from('<HHH',d)[2]
h=k.BeginUpdateResourceW(out,False)
if not h: sys.exit('cannot change the resources: %d'%ctypes.get_last_error())
group=struct.pack('<HHH',0,1,n)
for i in range(n):
    b=struct.unpack_from('<BBBBHHII',d,6+16*i); data=d[b[7]:b[7]+b[6]]
    group+=struct.pack('<BBBBHHIH',*b[:7],i+1)
    if not k.UpdateResourceW(h,3,i+1,0,data,len(data)): sys.exit('icon %d'%i)
k.UpdateResourceW(h,14,1,0,group,len(group))
if not k.EndUpdateResourceW(h,False): sys.exit('cannot save: %d'%ctypes.get_last_error())
with open(out,'r+b') as f: # a program with a window of its own, not one of the command line
    f.seek(0x3c); pe=struct.unpack('<I',f.read(4))[0]; f.seek(pe+4+20+68); was=struct.unpack('<H',f.read(2))[0]
    if was not in (2,3): sys.exit('unexpected kind %d'%was)
    f.seek(pe+4+20+68); f.write(struct.pack('<H',2))
print(out,os.path.getsize(out),'bytes,',n,'icon sizes')
