#!/bin/bash
# shot "<page?params>" out.png  — cdpshot that waits for rendered frames and retries black captures (SwiftShader under load)
for i in 1 2 3; do
  node "$(dirname "$0")/cdpshot.js" "$1" "$2" 3000 "$(cat "$(dirname "$0")/waitframes.js")" ${3:-1280} ${4:-720} 2>&1 | grep -iE "error|exception|\[actors\]|\[knight\]" | grep -v "^$" | head -5
  python -c "
import sys
from PIL import Image, ImageStat
sys.exit(0 if sum(ImageStat.Stat(Image.open(sys.argv[1]).convert('L')).mean) > 4 else 1)" "$2" && exit 0
  echo "black capture, retry $i"
done
