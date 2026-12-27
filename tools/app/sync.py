# Brings the game installed on this computer up to date without running the whole setup: copies only the files that
# changed (same list as build.py, no scenery packs). usage: python tools/app/sync.py [--dry] [--dir=<T-Flight folder>]
# [--skip=<regex>: leaves files out, e.g. an aircraft that is not finished] [--keep=<folder>: the replaced files go there]
# [--snap=<folder>: files found there replace the project's (last good state of what is being worked on)]
import os, re, sys, time, shutil, filecmp, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build as B

DIR = next((a[6:] for a in sys.argv if a.startswith('--dir=')), os.path.join(os.environ['LOCALAPPDATA'], 'Programs', 'T-Flight'))
APP, DRY = os.path.join(DIR, 'app'), '--dry' in sys.argv
SKIP = next((re.compile(a[7:]) for a in sys.argv if a.startswith('--skip=')), None)
KEEP = next((a[7:] for a in sys.argv if a.startswith('--keep=')), None)
SNAP = next((a[7:] for a in sys.argv if a.startswith('--snap=')), None)  # last good copies of files somebody is working on: used instead of the project's
if not os.path.exists(os.path.join(APP, 'flight.html')): sys.exit('no installed game in ' + DIR)
# the game is open as long as its browser window exists (own profile folder); the port says nothing, tests use it too
WINDOW = """if (Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" -ErrorAction Stop | Where-Object {
  $_.CommandLine -match 'T-Flight.browser' -and $_.CommandLine -match '--app=http://127' }) { 'OPEN' } else { 'CLOSED' }"""
if DIR.startswith(os.environ['LOCALAPPDATA']) and not DRY:
    if subprocess.run(['powershell', '-NoProfile', '-Command', WINDOW], capture_output=True, text=True).stdout.strip() != 'CLOSED': sys.exit('the game is running: close it first')

def files():
    for pat in B.INCLUDE:
        full = os.path.join(B.ROOT, pat)
        L = [full] if '*' not in pat else [os.path.join(os.path.dirname(full), f) for f in os.listdir(os.path.dirname(full)) if B.fnmatch.fnmatch(f, os.path.basename(pat))]
        for s in L:
            if os.path.isdir(s):
                for d, _, F in os.walk(s):
                    for f in F: yield os.path.relpath(os.path.join(d, f), B.ROOT)
            else: yield os.path.relpath(s, B.ROOT)

n = size = same = 0; tops = {}; left = []
for rel in sorted(set(files())):
    if B.skip(rel): continue
    a, b = os.path.join(B.ROOT, rel), os.path.join(APP, rel)
    if SNAP and os.path.exists(os.path.join(SNAP, rel)): a = os.path.join(SNAP, rel)
    if os.path.exists(b):
        x, y = os.stat(a), os.stat(b)
        if x.st_size == y.st_size and (abs(x.st_mtime - y.st_mtime) < 3 or filecmp.cmp(a, b, False)): same += 1; continue
    if SKIP and SKIP.search(rel.replace(os.sep, '/')): left.append(rel.replace(os.sep, '/')); continue
    n += 1; size += os.path.getsize(a); k = '/'.join(rel.replace(os.sep, '/').split('/')[:2]); tops.setdefault(k, []).append(os.path.basename(rel))
    if not DRY:
        if KEEP and os.path.exists(b):
            k = os.path.join(KEEP, rel); os.makedirs(os.path.dirname(k), exist_ok=True); shutil.copy2(b, k)
        os.makedirs(os.path.dirname(b), exist_ok=True); shutil.copy2(a, b + '.new'); os.replace(b + '.new', b)
if not DRY:
    exe = os.path.join(B.HERE, 'out', 'launcher', 'T-Flight.exe')
    if os.path.exists(exe) and not filecmp.cmp(exe, os.path.join(DIR, 'T-Flight.exe'), False):
        for i in range(20):  # (it can go on for some seconds after the window is closed)
            try: shutil.copy2(exe, DIR); print('launcher renewed'); break
            except PermissionError: time.sleep(.5)
        else: print('!! T-Flight.exe is still running: not renewed, start sync.py again')
    with open(os.path.join(DIR, 'OKU-BENI.txt'), 'w', encoding='utf-8-sig') as f: f.write(B.README)
for k, v in sorted(tops.items()): print(f'{k}: {len(v)}  ' + ', '.join(v[:14]) + (' ...' if len(v) > 14 else ''))
print(f'{"would copy" if DRY else "copied"} {n} files, {size / 2**20:.0f} MB; {same} unchanged')
if left: print(f'left out {len(left)}: ' + ', '.join(left))
