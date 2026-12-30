# env.sh: where the tools for the native game are (read by the other scripts, Git Bash on Windows or sh on Linux).
# rainpack and gcc: from _dbg/rpp when they are there, otherwise the ones that are installed (https://rowrain.com/rpp).
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
WROOT="$(cd "$ROOT" && (pwd -W 2>/dev/null || pwd))"          # the same as Windows programs want it
if [ -d "$ROOT/_dbg/rpp/bin" ]; then
    export RAINPACK_HOME="$WROOT/_dbg/rpp/home" RAINPACK_NO_PATH=1 RAINPACK_NO_CODE=1
    PATH="$ROOT/_dbg/rpp/bin:$ROOT/_dbg/rpp/gcc/mingw64/bin:$PATH"
fi
command -v rainpack.exe > /dev/null && RAINPACK=rainpack.exe || RAINPACK=rainpack
PY="$(command -v python3 || command -v python)"; case "$(uname -s)" in MINGW*|MSYS*) PY=python;; esac
export PATH ROOT WROOT RAINPACK PY
