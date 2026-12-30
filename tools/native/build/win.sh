#!/bin/sh
# win.sh test|release: builds the native game for Windows (in Git Bash). VK=1: the version for Vulkan, the one that is played; the version for
# OpenGL lies beside it and is started by it on computers without Vulkan 1.3.
#   test     quick to compile, slow to run:  native/build/test/T-Flight.exe (VK=1), T-Flight-OpenGL.exe    (about 8 minutes)
#   release                                  native/build/T-Flight.exe (VK=1), T-Flight-OpenGL.exe         (10 to 25 minutes, 5 GB of memory)
# OUT=folder: into another folder than native/build.
# The sources are copied first (native/src can be changed meanwhile); tools/native/loose.mjs makes them quicker to translate. rainpack translates
# them to one C file of 35 MB; gcc.c stands in front of the real compiler: mend.py repairs a mistake in that file, split.py cuts it into parts.
. "$(dirname "$0")/env.sh"; cd "$ROOT" || exit 1
HOW=${1:-test}; V=${VK:+-Vulkan}; W="_dbg/build_$HOW$V"; TOOLS="$ROOT/tools/native/build"; OUT="${OUT:-native/build}"; [ -n "$VK" ] && NAME=T-Flight.exe || NAME=T-Flight-OpenGL.exe; date
rm -rf "$W/src"; mkdir -p "$W/src" "$W/gcc" "$OUT/test"; cp native/rain.toml "$W/"
if [ -n "$VK" ]; then node tools/native/vulkan.mjs native/src "$W/vk" && node tools/native/loose.mjs "$W/vk" "$W/src" || exit 1; else node tools/native/loose.mjs native/src "$W/src" || exit 1; fi
REAL="$(command -v gcc)"; "$REAL" -O2 "$TOOLS/gcc.c" -o "$W/gcc/gcc.exe" || exit 1
export RPP_GCC="$(cygpath -m "$REAL")" RPP_MEND="$WROOT/tools/native/build/mend.py" RPP_SPLIT="$WROOT/tools/native/build/split.py" RPP_SAY=1
case "$RPP_GCC" in *.exe) ;; *) RPP_GCC="$RPP_GCC.exe";; esac
if [ "$HOW" = release ]; then export RPP_O=-O3 RPP_PARTS=${RPP_PARTS:-4} RPP_X="-flto=8 -Wa,-mbig-obj" RPP_SYM=1 RPP_CKEEP="$WROOT/$W/main.c" MAKE="$(cygpath -m "$(command -v mingw32-make)")"; else export RPP_O=${RPP_O:--O0}; fi
cd "$W/src" && PATH="$ROOT/$W/gcc:$PATH" nice -n ${NICE:-5} $RAINPACK build game.rpp 2>&1 | grep -v "^built" | head -n 20
cd "$ROOT"; [ -f "$W/src/game.exe" ] || { echo "NOT BUILT"; exit 1; }
if [ "$HOW" = release ]; then
    cp "$W/src/game.exe" "$W/names.exe"                     # the same program with the names in it: for finding a crash
    "$(dirname "$REAL")/strip.exe" -s "$W/src/game.exe"; python tools/native/finish.py "$W/src/game.exe" "$OUT/$NAME"
else mv -f "$W/src/game.exe" "$OUT/test/$NAME"; fi
echo "BUILT $NAME"; date
