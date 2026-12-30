# globals.py <folder>: file-level variables of the rpp sources without a start value (the language refuses to read them before something is stored)
import re,sys,os
d=sys.argv[1]
for n in sorted(os.listdir(d)):
    if not n.endswith('.rpp'): continue
    t=open(os.path.join(d,n),encoding='utf-8').read()
    depth=0; i=0; line=1; out=[]; cur=''; start=1
    while i<len(t):
        c=t[i]
        if t.startswith('//',i):
            j=t.find('\n',i); j=len(t) if j<0 else j; i=j; continue
        if t.startswith('"""',i):
            j=t.find('"""',i+3)+3; line+=t.count('\n',i,j); cur+='""'; i=j; continue
        if c=='"':
            j=i+1
            while t[j]!='"': j+=2 if t[j]=='\\' else 1
            cur+='""'; i=j+1; continue
        if c=='\n': line+=1
        if c in '{([': depth+=1
        if c in '})]':
            depth-=1
            if c=='}' and depth==0: cur=cur+'}' ; 
        if depth==0:
            if c==';':
                out.append((start,cur.strip())); cur=''; start=line
            elif c=='}' and not re.search(r'=\s*[^=]*$',cur.split('{')[0]) : cur=''; start=line
            else: cur+=c
        else: cur+=c if depth>0 else ''
        i+=1
    for (l,s) in out:
        s=re.sub(r'\s+',' ',s)
        if s.startswith(('pack ','extern ','import ')) or '=' in s: continue
        m=re.match(r'^(priv )?(final )?([\w.<>,\[\]]+) (\w+)$',s)
        if m: print(f'{n}:{l}: {s}')
