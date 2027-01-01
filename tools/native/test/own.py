# own.py: read in at the start of a test script (exec): the script starts itself again on a desktop of its own, so that the hidden windows of its test
# flights can never become the front window and take the keyboard from the user. Everything it starts ends with it (job object), also when it is stopped.
import sys,os,ctypes
from ctypes import wintypes as _w
if not os.environ.get('OWNDESK'):
    os.environ['OWNDESK']='1'
    _u=ctypes.WinDLL('user32',use_last_error=True); _k=ctypes.WinDLL('kernel32',use_last_error=True)
    _u.CreateDesktopW.restype=_w.HANDLE; _u.CreateDesktopW.argtypes=[_w.LPCWSTR,_w.LPCWSTR,ctypes.c_void_p,_w.DWORD,_w.DWORD,ctypes.c_void_p]
    _n='tflighttest%d'%os.getpid(); _d=_u.CreateDesktopW(_n,None,None,0,0x10000000,None)
    if not _d: sys.exit('no desktop of its own: %d'%ctypes.get_last_error())
    class _SI(ctypes.Structure): _fields_=[('cb',_w.DWORD),('r',_w.LPWSTR),('desk',_w.LPWSTR),('title',_w.LPWSTR)]+[(n,_w.DWORD) for n in ('x','y','xs','ys','xc','yc','fill','flags')]+[('show',_w.WORD),('cb2',_w.WORD),('r2',ctypes.c_void_p),('i',_w.HANDLE),('o',_w.HANDLE),('e',_w.HANDLE)]
    class _PI(ctypes.Structure): _fields_=[('p',_w.HANDLE),('t',_w.HANDLE),('pid',_w.DWORD),('tid',_w.DWORD)]
    class _BL(ctypes.Structure): _fields_=[('a',ctypes.c_int64),('b',ctypes.c_int64),('flags',_w.DWORD),('c',ctypes.c_size_t),('d',ctypes.c_size_t),('e',_w.DWORD),('f',ctypes.c_size_t),('g',_w.DWORD),('h',_w.DWORD)]
    class _XL(ctypes.Structure): _fields_=[('b',_BL),('io',ctypes.c_uint64*6),('m',ctypes.c_size_t*4)]
    _k.CreateJobObjectW.restype=_w.HANDLE; _k.GetStdHandle.restype=_w.HANDLE; _k.GetStdHandle.argtypes=[_w.DWORD]
    _k.SetInformationJobObject.argtypes=[_w.HANDLE,ctypes.c_int,ctypes.c_void_p,_w.DWORD]; _k.AssignProcessToJobObject.argtypes=[_w.HANDLE,_w.HANDLE]; _k.SetHandleInformation.argtypes=[_w.HANDLE,_w.DWORD,_w.DWORD]
    _j=_k.CreateJobObjectW(None,None); _x=_XL(); _x.b.flags=0x2000; _k.SetInformationJobObject(_j,9,ctypes.byref(_x),ctypes.sizeof(_x))
    _s=_SI(); _s.cb=ctypes.sizeof(_SI); _s.desk=_n; _s.flags=0x100; _s.i,_s.o,_s.e=[_k.GetStdHandle(v&0xffffffff) for v in (-10,-11,-12)]
    for _h in (_s.i,_s.o,_s.e):
        if _h: _k.SetHandleInformation(_h,1,1)
    import subprocess as _sp
    _p=_PI(); _l=_sp.list2cmdline([sys.executable,'-I',os.path.abspath(sys.argv[0]),*sys.argv[1:]]); sys.stdout.flush()
    if not _k.CreateProcessW(sys.executable,ctypes.create_unicode_buffer(_l),None,None,True,4,None,None,ctypes.byref(_s),ctypes.byref(_p)): sys.exit('cannot start: %d'%ctypes.get_last_error())
    _k.AssignProcessToJobObject(_j,_p.p); _k.ResumeThread.argtypes=[_w.HANDLE]; _k.ResumeThread(_p.t); _k.WaitForSingleObject.argtypes=[_w.HANDLE,_w.DWORD]
    while _k.WaitForSingleObject(_p.p,500)==0x102: pass
    _c=_w.DWORD(); _k.GetExitCodeProcess.argtypes=[_w.HANDLE,ctypes.c_void_p]; _k.GetExitCodeProcess(_p.p,ctypes.byref(_c)); os._exit(_c.value)
