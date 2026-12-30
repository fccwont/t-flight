# build.py [out file]: compiles the C source of the native game (from csource.sh, folder _dbg/linux/c) for Linux, x86-64, Debian 11 and newer.
# On Windows with zig (_dbg/linux/zig), on Linux with the compiler that is there (cc). The one big main.c is cut into parts (as in split.py for Windows).
# C=folder  O=-O2  PARTS=8  JOBS=2 (compilers at the same time)  SYM=1 (the names stay in the program)
import glob, os, re, shutil, subprocess, sys, time
T0 = time.time()
say = lambda *a: print('%5.1f s' % (time.time() - T0), *a, flush=True)
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
src = os.environ.get('C', '_dbg/linux/c'); N = int(os.environ.get('PARTS', '8')); J = int(os.environ.get('JOBS', '2')); O = os.environ.get('O', '-O2')
out = sys.argv[1] if len(sys.argv) > 1 else '_dbg/linux/T-Flight'; work = src + '_o' + O.replace('-', '')
zig = glob.glob('_dbg/linux/zig/*/zig.exe')
if os.name == 'nt':
    cache = os.path.abspath('_dbg/linux/zcache'); os.environ['ZIG_GLOBAL_CACHE_DIR'] = os.environ['ZIG_LOCAL_CACHE_DIR'] = cache
    cc = [os.path.abspath(zig[0]), 'cc', '-target', 'x86_64-linux-gnu.2.31', '-fno-sanitize=undefined']
else: cc = [os.environ.get('CC', 'cc')]
os.makedirs(work, exist_ok=True)

raw = open(src + '/main.c', 'rb').read(); L = raw.split(b'\n')
name = re.compile(rb'^/\* (.*) \*/$')
first = next(i for i, x in enumerate(L) if x.startswith(b'typedef struct { Obj h;'))      # where the program's own part begins
prog = next(i for i, x in enumerate(L) if x.startswith(b'static int rp_program(void) {'))
start = None
for i in range(first, prog):
    if L[i].startswith(b'static ') and L[i].endswith(b'{'): start = i - 1 if name.match(L[i - 1]) else i; break
own, others = [], []                    # what stands above the functions: once for the part that has the variables, once for all others
def both(x): own.append(x); others.append(x)
i = 0
while i < start:
    x = L[i]; i += 1
    if x == b'#define TLS static TLS_WORD': own.append(b'#define TLS TLS_WORD'); others.append(b'#define TLS extern TLS_WORD'); continue
    if x == b'#define TLS static': own.append(b'#define TLS'); others.append(b'#define TLS extern'); continue
    if x.startswith(b'int main('): own.append(x); others.append(b'static ' + x.replace(b'int main(', b'int main_unused(')); continue
    if i <= first and re.match(rb'^(?!static|typedef|extern|struct|enum|union|TLS|int main)[A-Za-z_][\w \*]*\([^;]*\) \{', x):
        own.append(x); others.append(b'static ' + x); continue
    if x.startswith(b'TLS ') and b' = ' in x: own.append(x); others.append(x[:x.index(b' = ')] + b';'); continue
    if not x.startswith(b'static ') or x.startswith(b'static inline'): both(x); continue
    y = x[7:]
    if re.match(rb'^static [\w \*]*\bf\d+\(.*\);$', x): both(y); continue
    if i <= first:                                                       # the run time
        if b'(' in x.split(b'=')[0]: both(x); continue
        m = re.match(rb'^static (.*);(\s*/\*.*\*/)?$', x)
        if not m: both(x); continue
        own.append(y); others.append(b'extern ' + re.sub(rb' = [^,;]+', b'', m.group(1)) + b';'); continue
    if re.match(rb'^static struct \{[^}]*\} \w+ = ', x): own.append(y); others.append(b'extern ' + y[:y.index(b' = ')] + b';'); continue
    if y.endswith(b');') and b'=' not in y: both(y); continue               # a prototype
    if re.match(rb'^[\w\s\*]+\(.*\) \{.*\}$', y): own.append(y); others.append(y[:y.index(b') {') + 1] + b';'); continue
    m = re.match(rb'^(.*?)( = .*)?;$', y)
    if m and b'(' not in m.group(1): own.append(y); others.append(b'extern ' + m.group(1) + b';'); continue
    both(x)
marks = set(k for k in range(start, prog) if name.match(L[k]) and L[k - 1] in (b'', b'}'))
body = [x[7:] if x.startswith(b'static ') and x.endswith(b'{') and not x.startswith(b'static inline') else x for x in L[start:prog]]
cuts = [start]; whole = sum(len(x) for x in body); run = 0
for k in range(start, prog):
    if k in marks and run >= whole * len(cuts) / N and len(cuts) < N: cuts.append(k)
    run += len(L[k])
cuts.append(prog)

flags = [O, '-std=gnu11', '-fno-strict-aliasing', '-fwrapv', '-w', '-fvisibility=hidden', '-I', src, '-I', 'native/linux/include']
jobs = []
def job(c, more=()): jobs.append((c, os.path.join(work, os.path.basename(c)[:-2] + '.o'), list(more)))
for k in range(len(cuts) - 1):
    p = os.path.join(work, 'p%d.c' % k)
    text = b'\n'.join(own if k == 0 else others) + b'\n' + b'\n'.join(body[cuts[k] - start:cuts[k + 1] - start]) + b'\n' + (b'\n'.join(L[prog:]) if k == 0 else b'static int rp_program(void) { return 0; }\n')
    if not os.path.exists(p) or open(p, 'rb').read() != text: open(p, 'wb').write(text)
    job(p)
job(src + '/externs.c', ['-include', 'native/linux/rename.h']); job(src + '/os.c'); job('native/linux/tflinux.c')
say(len(jobs), 'files', O, J, 'at a time')
todo = [j for j in jobs if not (os.path.exists(j[1]) and os.path.getmtime(j[1]) > os.path.getmtime(j[0]))]; running = []; bad = 0
while todo or running:
    while todo and len(running) < J:
        c, o, more = todo.pop(0); running.append((subprocess.Popen(cc + ['-c'] + flags + more + [c, '-o', o]), c, time.time()))
    time.sleep(0.2)
    for r in running[:]:
        if r[0].poll() is None: continue
        running.remove(r); say(os.path.basename(r[1]), 'ok' if r[0].returncode == 0 else 'FAILED', '%.0f s' % (time.time() - r[2])); bad += r[0].returncode != 0
if bad: sys.exit('NOT BUILT')
code = subprocess.call(cc + [O] + [j[1] for j in jobs] + ['-o', out] + ([] if os.environ.get('SYM') else ['-s']) + ['-lm', '-ldl', '-lpthread'])
say('BUILT %s, %.1f MB' % (out, os.path.getsize(out) / 1e6) if code == 0 else 'NOT BUILT')
sys.exit(code)
