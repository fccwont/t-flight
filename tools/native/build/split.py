# split.py <real gcc> <all words of the gcc call>: cuts the one big main.c of rpp into parts which are compiled at the same time, then links them.
import os, re, subprocess, sys, tempfile, time, shutil
real, words = sys.argv[1], sys.argv[2:]
T0 = time.time(); N = int(os.environ.get('RPP_PARTS', '8'))
say = lambda *a: os.environ.get('RPP_SAY') and print('%5.1f s' % (time.time() - T0), *a, file=sys.stderr, flush=True)
def plain():
    sys.exit(subprocess.call([real] + words))
mains = [w for w in words if os.path.basename(w) == 'main.c']
if not mains or '-o' not in words: plain()
raw = open(mains[0], 'rb').read()
if len(raw) < 3_000_000: plain()
L = raw.split(b'\n')
name = re.compile(rb'^/\* (.*) \*/$')
first = next(i for i, x in enumerate(L) if x.startswith(b'typedef struct { Obj h;'))      # where the program's own part begins
prog = next(i for i, x in enumerate(L) if x.startswith(b'static int rp_program(void) {'))
# the first function: a comment line with a name, followed by a function
start = None
for i in range(first, prog):
    if L[i].startswith(b'static ') and L[i].endswith(b'{'): start = i - 1 if name.match(L[i - 1]) else i; break
state = re.compile(rb'^static (?!inline)([^(=]*?)(\w+(?:\[\w*\])?)( = .*)?;(\s*/\*.*\*/)?$')
own, others = [], []
odd = 0
def both(x): own.append(x); others.append(x)
i = 0
while i < start:
    x = L[i]; i += 1
    if x == b'#define TLS static TLS_WORD': own.append(b'#define TLS TLS_WORD'); others.append(b'#define TLS extern TLS_WORD'); continue
    if x == b'#define TLS static': own.append(b'#define TLS'); others.append(b'#define TLS extern'); continue
    if x.startswith(b'int main('): own.append(x); others.append(b'static ' + x.replace(b'int main(', b'int main_unused(')); continue
    if i <= first and re.match(rb'^(?!static|typedef|extern|struct|enum|union|TLS|int main)[A-Za-z_][\w \*]*\([^;]*\) \{', x):      # an open function of the run time: only once
        own.append(x); others.append(b'static ' + x); say('open', x[:80]); continue
    if x.startswith(b'TLS ') and b' = ' in x: own.append(x); others.append(x[:x.index(b' = ')] + b';'); continue
    if not x.startswith(b'static ') or x.startswith(b'static inline'): both(x); continue
    y = x[7:]
    if re.match(rb'^static [\w \*]*\bf\d+\(.*\);$', x): both(y); continue
    if i <= first:                                                       # the run time
        if b'(' in x.split(b'=')[0]: both(x); continue
        m = re.match(rb'^static (.*);(\s*/\*.*\*/)?$', x)
        if not m: both(x); odd += 1; continue
        own.append(y); others.append(b'extern ' + re.sub(rb' = [^,;]+', b'', m.group(1)) + b';'); continue
    if re.match(rb'^static struct \{[^}]*\} \w+ = ', x):
        own.append(y); others.append(b'extern ' + y[:y.index(b' = ')] + b';'); continue
    if y.endswith(b');') and b'=' not in y: both(y); continue               # a prototype
    if re.match(rb'^[\w\s\*]+\(.*\) \{.*\}$', y): own.append(y); others.append(y[:y.index(b') {') + 1] + b';'); continue
    m = re.match(rb'^(.*?)( = .*)?;$', y)
    if m and b'(' not in m.group(1): own.append(y); others.append(b'extern ' + m.group(1) + b';'); continue
    both(x); odd += 1; say('odd', i, x[:120])
say('head', start, 'lines, odd', odd)
# the functions, cut into parts of the same length
marks = [k for k in range(start, prog) if name.match(L[k]) and L[k - 1] in (b'', b'}')]
body = [x[7:] if x.startswith(b'static ') and x.endswith(b'{') and not x.startswith(b'static inline') else x for x in L[start:prog]]
cuts = [start]; size = 0; whole = sum(len(x) for x in body); at = 0
offs = []; run = 0; ms = set(marks)
for k in range(start, prog):
    if k in ms and run >= whole * len(cuts) / N and len(cuts) < N: cuts.append(k)
    run += len(L[k])
cuts.append(prog)
folder = tempfile.mkdtemp(prefix='rppsplit')
flags = [w for w in words if w.startswith('-') and not w.startswith(('-l', '-Wl', '-o')) and w not in ('-s', '-static')]
libs = [w for w in words if w.startswith(('-l', '-Wl')) or w in ('-s', '-static')]
out = words[words.index('-o') + 1]
extra = [w for w in words if w.endswith('.c') and w != mains[0]]
jobs = []; objs = []
where = os.path.dirname(os.path.abspath(mains[0]))
def job(src, obj, more=()):
    objs.append(obj); jobs.append(subprocess.Popen([real, '-c'] + flags + list(more) + ['-I', where, src, '-o', obj]))
for k in range(len(cuts) - 1):
    p = os.path.join(folder, 'p%d.c' % k)
    with open(p, 'wb') as f:
        f.write(b'\n'.join(own if k == 0 else others)); f.write(b'\n')
        f.write(b'\n'.join(body[cuts[k] - start:cuts[k + 1] - start])); f.write(b'\n')
        f.write(b'\n'.join(L[prog:]) if k == 0 else b'static int rp_program(void) { return 0; }\n')
    job(p, os.path.join(folder, 'p%d.o' % k), ['-fno-keep-static-consts'])
for k, e in enumerate(extra): job(e, os.path.join(folder, 'x%d.o' % k))
say('written, compiling', len(jobs), 'files')
bad = [j for j in jobs if j.wait()]
say('compiled, failed:', len(bad))
if bad:
    if os.environ.get('RPP_SAY'): print(folder, file=sys.stderr); sys.exit(1)
    shutil.rmtree(folder, True); plain()
code = subprocess.call([real] + [w for w in flags if not w.startswith('-f') or w.startswith('-flto')] + objs + ['-o', out] + libs)
say('linked', code)
if os.environ.get('RPP_KEEP'): print(folder, file=sys.stderr)
else: shutil.rmtree(folder, True)
if code: plain()
sys.exit(0)
