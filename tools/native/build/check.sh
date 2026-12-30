#!/bin/sh
# check.sh [file.rpp]: looks for mistakes in the native game without building it (some seconds); SRC=other folder
. "$(dirname "$0")/env.sh"; cd "$ROOT/${SRC:-native/src}" || exit 1
$RAINPACK check ${1:-game.rpp} 2>&1 | head -n ${2:-70}
"$PY" "$ROOT/tools/native/build/globals.py" "$ROOT/${SRC:-native/src}"
