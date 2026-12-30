#!/bin/sh
# build.sh: the native game for Linux, on Windows (Git Bash) or on Linux: native/build/T-Flight
# Needs: node, python 3, rainpack; on Windows also zig in _dbg/linux/zig (https://ziglang.org/download, 0.15), on Linux: gcc or clang.
#   JOBS=2 fewer compilers at the same time (each needs up to 1.5 GB of memory)
cd "$(dirname "$0")/../../.." || exit 1
sh tools/native/linux/csource.sh || exit 1
PY=python3; case "$(uname -s)" in MINGW*|MSYS*) PY=python;; esac
mkdir -p native/build; JOBS=${JOBS:-4} PARTS=${PARTS:-12} $PY -I tools/native/linux/build.py native/build/T-Flight
