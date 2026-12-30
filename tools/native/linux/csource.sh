#!/bin/sh
# csource.sh: the native game as C source (rain plus plus -> C), into _dbg/linux/c. The C source is the same for Windows and Linux.
# Works on Windows (Git Bash) and on Linux. VK=1: of the Vulkan version, into _dbg/linux/cvk
. "$(dirname "$0")/../build/env.sh"; cd "$ROOT" || exit 1
T="_dbg/linux/t${VK:+vk}"; rm -rf "$T"; mkdir -p "$T/src" "$T/gcc" "_dbg/linux/c${VK:+vk}"; cp native/rain.toml "$T/"
if [ -n "$VK" ]; then node tools/native/vulkan.mjs native/src "$T/vk" && node tools/native/loose.mjs "$T/vk" "$T/src" || exit 1; else node tools/native/loose.mjs native/src "$T/src" || exit 1; fi
export RPP_SPLIT="$WROOT/tools/native/linux/take.py" RPP_KEEPTO="$WROOT/_dbg/linux/c${VK:+vk}" RPP_MEND="$WROOT/tools/native/build/mend.py"
case "$(uname -s)" in
MINGW*|MSYS*)   # a small program stands in front of gcc; it hands the C files to take.py instead of compiling them
    REAL="$(command -v gcc)"; "$REAL" -O2 tools/native/build/gcc.c -o "$T/gcc/gcc.exe" || exit 1
    export RPP_GCC="$(cygpath -m "$REAL")" RPP_O=-O0; case "$RPP_GCC" in *.exe) ;; *) RPP_GCC="$RPP_GCC.exe";; esac; FIRST="$ROOT/$T/gcc";;
*) export RPP_GCC="$(command -v gcc || command -v cc)"; FIRST="$ROOT/tools/native/linux/bin";;
esac
cd "$T/src" && PATH="$FIRST:$PATH" nice -n ${NICE:-10} $RAINPACK build game.rpp 2>&1 | grep -v "^built" | head -n 20
cd "$ROOT"; ls -l "_dbg/linux/c${VK:+vk}"; date
