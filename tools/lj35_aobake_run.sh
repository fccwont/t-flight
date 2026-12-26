#!/bin/bash
# Bake the Learjet cockpit AO: loads the sim headless, runs tools/lj35_aobake.js, writes sim/aircraft/jet/lj35_ao.json
cd "$(dirname "$0")/.."
echo '[{"name":"aobake","wait":1000,"file":"tools/lj35_aobake.js"}]' > _dbg/aobake.json
CDP_MAX=1500000 node tools/cdpmulti.js "flight.html?auto=1&aircraft=lj35&quality=low&state=cold" _dbg/ _dbg/aobake.json 30000 > _dbg/aobake.log 2>&1
grep -v "AOJSON\|AOEND" _dbg/aobake.log | grep -iE "console|error|exception" | head
grep "^console: AOJSON " _dbg/aobake.log | sed 's/^console: AOJSON //' | tr -d '\n' > sim/aircraft/jet/lj35_ao.json
python -c "import json;d=json.load(open('sim/aircraft/jet/lj35_ao.json'));print('meshes',len(d))"
