# take.py: stands where split.py stands when the game is built for Windows: keeps the C files which rainpack has written (folder RPP_KEEPTO); nothing is compiled
import os, shutil, sys
words, to = sys.argv[2:], os.environ['RPP_KEEPTO']
os.makedirs(to, exist_ok=True)
for w in words:
    if w.endswith('.c'): shutil.copy(w, to)
open(words[words.index('-o') + 1], 'wb').write(b'MZ')
