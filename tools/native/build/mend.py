# mend.py <main.c>: repairs a mistake of the rpp compiler (0.10.3) in the C source it has written: a loop with "step" gets a variable s<N>, which
# hides the text constant s<N> in the rest of the block. All text constants get another name.
import os,re,sys
p=sys.argv[1]; b=open(p,'rb').read(); keep=os.environ.get('RPP_CKEEP')   # RPP_CKEEP=file: a copy of the repaired source
if b'} txt1 = ' in b or b'rp_program' not in b: sys.exit()
c,d=re.subn(rb'(?m)^(static struct \{ int64_t rc, len, letters; char s\[\d+\]; \} )s(\d+) = ',rb'\1txt\2 = ',b)
c,u=re.subn(rb'\(Str \*\)&s(\d+)\b',rb'(Str *)&txt\1',c)
left=re.findall(rb'&s\d+\b',c)
if not d or left: print('mend.py: the C source looks different now, left as it is:',d,u,len(left),file=sys.stderr); sys.exit()
open(p,'wb').write(c)
if keep: open(keep,'wb').write(c)
