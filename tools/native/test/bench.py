# bench.py <file.glsl> …: time of several versions of the collecting pass (crisp.rpp), by turns, at rest and in motion, on a desktop of its own.
# Needs native/src/bench.exe: copy bench.rpp to native/src, build it there, take the copy away again.
import os; exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'own.py'),encoding='utf-8').read())
import subprocess,sys
s=subprocess.STARTUPINFO(); s.dwFlags|=subprocess.STARTF_USESHOWWINDOW; s.wShowWindow=0
root=os.path.abspath(__file__)
while not os.path.isdir(os.path.join(root,'native','src')): root=os.path.dirname(root)
r=subprocess.run([os.path.join(root,'native','src','bench.exe'),*[a if a.startswith('--') else os.path.abspath(a) .replace('\\','/') for a in sys.argv[1:]]],startupinfo=s,capture_output=True,timeout=50,cwd=root)
print(r.stdout.decode('utf-8','replace')[:6000],r.stderr.decode('utf-8','replace')[:600])
