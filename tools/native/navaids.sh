# navaids.sh: writes native/data/navaids.txt, the radio stations of the Turkey map as the browser game makes them (VOR, NDB and one ILS per runway end).
cd "$(dirname "$0")/../.."; rm -f _dbg/out/navaids.txt
JS='const g=sim.world.geo,L=(x,z)=>g.toLatLon(x,z);const t=sim.world.navaids.map(n=>{const p=L(n.x,n.z),h=n.threshold&&L(n.threshold[0],n.threshold[2]);return [n.type,n.id,n.name,n.freq,p[0].toFixed(7),p[1].toFixed(7),(+n.elev).toFixed(2),n.range,n.course??"-",n.gsAngle??"-",...(h?[h[0].toFixed(7),n.threshold[1].toFixed(2),h[1].toFixed(7)]:["-","-","-"]),n.airport||"",n.runway||""].join("\t")}).join("\n");await fetch("/_dbg/out/navaids.txt",{method:"PUT",body:t});console.log("STATIONS "+sim.world.navaids.length+" airports "+sim.world.airports.length)'
MAX=95 timeout 118 bash _dbg/tw/civ.sh nav "aircraft=sr22&world=earth&start=runway&time=11" "$(python -c 'import json,sys;print(json.dumps([["nav",sys.argv[1],500]]))' "$JS")" 640 360
command grep -a "STATIONS" _dbg/tw/c_nav.log | cut -c1-200
[ -s _dbg/out/navaids.txt ] && cp _dbg/out/navaids.txt native/data/navaids.txt && command cut -f1 native/data/navaids.txt | sort | uniq -c
