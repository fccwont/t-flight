# What stands where on the An-225's flight deck, asked from the browser game: bash tools/native/an225_tables.sh (about two minutes, needs ~5 GB of memory)
cd "$(dirname "$0")/../.."
sh _dbg/idle.sh > /dev/null || { echo busy; exit 1; }
until mkdir _dbg/gpu.lock 2>/dev/null; do sleep .3; done; trap 'rmdir _dbg/gpu.lock' EXIT
LOG=1 MINFREE=${MINFREE:-600} timeout 230 node tools/native/page.mjs "flight.html?aircraft=an225&auto=1&notraffic=1&noaerial&nowarm=1&world=earth&start=runway&time=11&view=cockpit" "$(cat tools/native/an225_tables.js)" 220
node tools/native/an225_tables.mjs
