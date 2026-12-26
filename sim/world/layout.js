// Static world layout: airports (runways, taxiways, aprons, buildings), navaids, towns, roads, landmarks.
// Positions are in world meters (east = +x, north = -z). Elevations are derived from the terrain model.
const DEG = Math.PI / 180;

export const AIRPORT_SPECS = [
  {
    id: 'XTEN', name: 'Tenby Regional', x: 2500, z: 6000, heading: 90, blend: 500, elevMin: 8,
    runways: [
      { ends: ['09', '27'], u: 0, v: 0, length: 1800, width: 30, surface: 'asphalt', ils: [true, false], papi: [true, true], als: [false, false] },
      { ends: ['04', '22'], hdg: 40, u: -560, v: -60, length: 1300, width: 30, surface: 'asphalt', papi: [true, true] },
    ],
    taxiways: [
      [-900, 150, 900, 150, 18], [-890, 15, -890, 150, 18], [-450, 15, -450, 150, 18], [0, 15, 0, 150, 18],
      [450, 15, 450, 150, 18], [890, 15, 890, 150, 18],
    ],
    aprons: [[-360, 360, 159, 330], [390, 720, 159, 270]],
    buildings: [
      { type: 'terminal', u: 0, v: 375, w: 190, d: 38, h: 12 },
      { type: 'tower', u: -440, v: 300, h: 30 },
      { type: 'hangar', u: 460, v: 315, w: 45, d: 40, h: 14 },
      { type: 'hangar', u: 560, v: 315, w: 45, d: 40, h: 14 },
      { type: 'hangar', u: 660, v: 315, w: 40, d: 35, h: 12 },
      { type: 'shed', u: -250, v: 370, w: 40, d: 25, h: 7 },
      { type: 'gse', u: -165, v: 349, w: 30, d: 20, h: 8 },
      { type: 'fuel', u: 760, v: 200 },
      { type: 'carpark', u: 0, v: 440, w: 200, d: 60 },
    ],
    parked: [
      { u: 420, v: 200, rot: 180, kind: 'ga' }, { u: 445, v: 200, rot: 180, kind: 'ga' }, { u: 470, v: 200, rot: 180, kind: 'ga' },
      { u: 495, v: 200, rot: 180, kind: 'ga' }, { u: 540, v: 205, rot: 180, kind: 'twin' }, { u: 600, v: 230, rot: 180, kind: 'ga' },
      { u: -200, v: 290, rot: 180, kind: 'turboprop' }, { u: -120, v: 290, rot: 180, kind: 'turboprop' }, { u: 120, v: 290, rot: 180, kind: 'bizjet' },
    ],
    windsocks: [[-700, -45], [700, -45]], beacon: [-480, 330],
  },
  {
    id: 'XINT', name: 'Port Royal International', x: -17500, z: 4500, heading: 60, blend: 600, elevMin: 6,
    runways: [
      { ends: ['06L', '24R'], u: 0, v: 0, length: 2500, width: 45, surface: 'asphalt', ils: [true, true], papi: [true, true], als: [true, true] },
      { ends: ['06R', '24L'], u: 350, v: 900, length: 1800, width: 30, surface: 'asphalt', papi: [true, true] },
    ],
    taxiways: [
      [-1260, 190, 1260, 190, 23], [-1240, 22, -1240, 190, 23], [-700, 22, -700, 190, 23], [0, 22, 0, 190, 23],
      [600, 22, 600, 190, 23], [1240, 22, 1240, 190, 23],
      [-560, 720, 1260, 720, 23], [-540, 720, -540, 885, 23], [350, 720, 350, 885, 23], [1240, 720, 1240, 885, 23],
      [-700, 190, -700, 720, 23], [1100, 190, 1100, 720, 23],
    ],
    aprons: [[-480, 560, 201, 430], [700, 1000, 201, 360]],
    buildings: [
      { type: 'terminal', u: 40, v: 500, w: 560, d: 70, h: 18, big: true },
      { type: 'tower', u: -620, v: 500, h: 52 },
      { type: 'hangar', u: 760, v: 420, w: 70, d: 55, h: 20 },
      { type: 'hangar', u: 880, v: 420, w: 70, d: 55, h: 20 },
      { type: 'hangar', u: 980, v: 420, w: 50, d: 45, h: 16 },
      { type: 'carpark', u: 40, v: 590, w: 400, d: 80 },
      { type: 'office', u: -380, v: 600, w: 60, d: 30, h: 30 },
      { type: 'gse', u: -395, v: 452, w: 34, d: 20, h: 9 },
      { type: 'office', u: 450, v: 610, w: 50, d: 30, h: 24 },
      { type: 'fuel', u: -560, v: 620 },
    ],
    parked: [
      { u: -380, v: 405, rot: 180, kind: 'jet' }, { u: -270, v: 405, rot: 180, kind: 'jet' }, { u: -160, v: 405, rot: 180, kind: 'jet' },
      { u: -50, v: 405, rot: 180, kind: 'jet' }, { u: 140, v: 405, rot: 180, kind: 'turboprop' }, { u: 240, v: 405, rot: 180, kind: 'jet' },
      { u: 380, v: 400, rot: 180, kind: 'bizjet' }, { u: 760, v: 280, rot: 180, kind: 'jet' }, { u: 880, v: 280, rot: 180, kind: 'turboprop' },
    ],
    windsocks: [[-1000, -60], [1000, -60]], beacon: [-640, 560],
  },
  {
    id: 'XPEK', name: 'Peak Valley', x: 6800, z: -10000, heading: 75, blend: 900, elevMin: 50,
    runways: [{ ends: ['07', '25'], u: 0, v: 0, length: 1100, width: 23, surface: 'asphalt', papi: [true, true] }],
    taxiways: [[-200, 12, -200, 80, 15], [-300, 80, 100, 80, 15]],
    aprons: [[-320, -80, 88, 170]],
    buildings: [
      { type: 'hangar', u: -270, v: 205, w: 35, d: 30, h: 10 },
      { type: 'hangar', u: -220, v: 205, w: 35, d: 30, h: 10 },
      { type: 'shed', u: -130, v: 160, w: 22, d: 14, h: 6 },
      { type: 'gse', u: -150, v: 200, w: 24, d: 16, h: 7.5 },
      { type: 'fuel', u: -60, v: 110 },
    ],
    parked: [{ u: -280, v: 130, rot: 180, kind: 'ga' }, { u: -250, v: 130, rot: 180, kind: 'ga' }, { u: -170, v: 135, rot: 180, kind: 'ga' }],
    windsocks: [[0, -40]],
  },
  {
    id: 'XGUL', name: 'Gull Point', x: -6200, z: 14200, heading: 80, blend: 350, elevMin: 4,
    runways: [{ ends: ['08', '26'], u: 0, v: 0, length: 750, width: 30, surface: 'grass' }],
    taxiways: [], aprons: [],
    grassAprons: [[-120, 0, 30, 90]],
    buildings: [{ type: 'hangar', u: -70, v: 115, w: 25, d: 22, h: 7 }, { type: 'shed', u: -20, v: 110, w: 12, d: 10, h: 4 }, { type: 'gse', u: -112, v: 112, w: 22, d: 16, h: 7 }],
    parked: [{ u: -100, v: 60, rot: 180, kind: 'ga' }, { u: -40, v: 60, rot: 180, kind: 'ga' }],
    windsocks: [[60, -35]],
  },
  {
    id: 'XEIL', name: 'Eastisle', x: 34700, z: 9300, heading: 64, blend: 350, elevMin: 6,
    runways: [{ ends: ['06', '24'], u: 0, v: 0, length: 1250, width: 25, surface: 'asphalt', papi: [true, true] }],
    taxiways: [[-560, 12, -560, 95, 15], [-560, 95, 120, 95, 15], [120, 12, 120, 95, 15]],
    aprons: [[-400, -150, 103, 190]],
    buildings: [
      { type: 'terminal', u: -275, v: 225, w: 70, d: 22, h: 8 },
      { type: 'hangar', u: -110, v: 210, w: 40, d: 35, h: 12 },
      { type: 'tower', u: -380, v: 240, h: 16 },
      { type: 'gse', u: -195, v: 206, w: 26, d: 16, h: 7.5 },
      { type: 'fuel', u: -140, v: 130 },
    ],
    parked: [{ u: -350, v: 150, rot: 180, kind: 'turboprop' }, { u: -250, v: 150, rot: 180, kind: 'ga' }, { u: -220, v: 150, rot: 180, kind: 'ga' }],
    windsocks: [[400, -40]], beacon: [-400, 230],
  },
  {
    id: 'XWHT', name: 'Whitfield', x: 15000, z: 1800, heading: 0, blend: 400, elevMin: 8,
    runways: [
      { ends: ['36', '18'], hdg: 360, u: 0, v: 0, length: 1000, width: 23, surface: 'asphalt', papi: [true, false] },
      { ends: ['09', '27'], hdg: 90, u: 150, v: 160, length: 620, width: 30, surface: 'grass' },
    ],
    taxiways: [[-420, 12, -420, 75, 15], [-420, 75, 0, 75, 15], [0, 12, 0, 75, 15]],
    aprons: [[-260, -60, 83, 160]],
    buildings: [
      { type: 'hangar', u: -220, v: 195, w: 35, d: 30, h: 10 },
      { type: 'hangar', u: -150, v: 195, w: 35, d: 30, h: 10 },
      { type: 'shed', u: -90, v: 180, w: 20, d: 14, h: 5 },
      { type: 'gse', u: -40, v: 176, w: 24, d: 16, h: 7.5 },
    ],
    parked: [{ u: -230, v: 120, rot: 180, kind: 'ga' }, { u: -200, v: 120, rot: 180, kind: 'ga' }, { u: -150, v: 125, rot: 180, kind: 'twin' }],
    windsocks: [[250, -40]],
  },
  {
    // military air base on the Southwest isle (A400M cargo missions): long runway, parallel taxiway, big transport
    // apron, maintenance hangars and a row of hardened aircraft shelters
    id: 'XMIL', name: 'Gannet Island Air Base', x: -26250, z: 22500, heading: 75, blend: 500, elevMin: 10, military: true,
    runways: [
      { ends: ['08', '26'], u: 0, v: 0, length: 3000, width: 45, surface: 'asphalt', ils: [true, true], papi: [true, true], als: [true, false] },
    ],
    taxiways: [
      [-1450, 180, 1450, 180, 23], [-1450, 22, -1450, 180, 23], [-700, 22, -700, 180, 23], [0, 22, 0, 180, 23],
      [700, 22, 700, 180, 23], [1450, 22, 1450, 180, 23],
    ],
    aprons: [[-560, 460, 192, 420], [620, 1300, 192, 300]],
    buildings: [
      { type: 'tower', u: -680, v: 300, h: 34 },
      { type: 'hangar', u: -400, v: 452, w: 80, d: 60, h: 24 },
      { type: 'hangar', u: -290, v: 452, w: 80, d: 60, h: 24 },
      { type: 'hangar', u: -180, v: 452, w: 80, d: 60, h: 24 },
      { type: 'office', u: 80, v: 470, w: 70, d: 26, h: 12 },
      { type: 'office', u: 230, v: 470, w: 50, d: 24, h: 9 },
      { type: 'shed', u: 360, v: 462, w: 40, d: 22, h: 8 },
      { type: 'shelter', u: 700, v: 330, w: 26, d: 36, h: 11 },
      { type: 'shelter', u: 800, v: 330, w: 26, d: 36, h: 11 },
      { type: 'shelter', u: 900, v: 330, w: 26, d: 36, h: 11 },
      { type: 'shelter', u: 1000, v: 330, w: 26, d: 36, h: 11 },
      { type: 'shelter', u: 1100, v: 330, w: 26, d: 36, h: 11 },
      { type: 'shelter', u: 1200, v: 330, w: 26, d: 36, h: 11 },
      { type: 'fuel', u: -840, v: 250 },
      { type: 'fuel', u: -800, v: 250 },
      { type: 'carpark', u: 150, v: 530, w: 220, d: 50 },
    ],
    parked: [
      { u: -380, v: 300, rot: 180, kind: 'turboprop' }, { u: -260, v: 300, rot: 180, kind: 'turboprop' },
      { u: 340, v: 300, rot: 180, kind: 'turboprop' },
    ],
    windsocks: [[-1250, -60], [1250, -60]], beacon: [-720, 360],
  },
];

export const TOWN_SPECS = [
  { name: 'Tenby', x: 8000, z: 11200, r: 2300, angle: 0.18, block: 110, kind: 'city' },
  { name: 'Westport', x: -21500, z: 7000, r: 1200, angle: -0.35, block: 95, kind: 'town' },
  { name: 'Seabridge', x: 23500, z: 6200, r: 750, angle: 0.4, block: 85, kind: 'village' },
  { name: 'Eastisle', x: 37600, z: 11300, r: 650, angle: -0.45, block: 80, kind: 'village' },
  { name: 'Hollin', x: -3600, z: -4300, r: 560, angle: 0.25, block: 75, kind: 'village' },
  { name: 'Whitfield', x: 17800, z: 3600, r: 700, angle: 0.0, block: 85, kind: 'village' },
  { name: 'Southcliff', x: -12500, z: 12000, r: 800, angle: 0.6, block: 85, kind: 'village' },
  { name: 'Northcove', x: -2300, z: -13900, r: 450, angle: 0.25, block: 70, kind: 'village' },
  { name: 'Marrow', x: 5500, z: -2000, r: 650, angle: -0.2, block: 80, kind: 'village' },
  { name: 'Lakeby', x: -9600, z: 3700, r: 520, angle: 0.1, block: 75, kind: 'village' },
];

export const LAKE_SPECS = [
  { name: 'Lake Merrow', x: -8800, z: 7600, r: 950, depth: 14 },
  { name: 'Tarn Loch', x: -10500, z: -8600, r: 650, depth: 25 },
  { name: 'Mill Pond', x: 11500, z: 7800, r: 380, depth: 6 },
];

// Roads as waypoint polylines (smoothed and draped at build time)
export const ROAD_SPECS = [
  { w: 9, pts: [[-21500, 7000], [-19300, 6500], [-17000, 6200], [-13500, 6300], [-11500, 5200], [-9600, 3700], [-6500, 4600], [-3000, 5700], [-200, 6900], [2500, 7100], [5500, 9600], [8000, 11200]] },
  { w: 8, pts: [[8000, 11200], [11500, 10200], [14500, 8300], [18500, 7000], [21500, 6400], [23500, 6200], [25600, 6600], [26700, 7050]] },
  { w: 8, bridge: true, pts: [[26700, 7050], [28700, 7550]] },
  { w: 7, pts: [[28700, 7550], [31000, 8600], [33300, 9200], [35500, 10300], [37600, 11300]] },
  { w: 7, pts: [[2500, 7100], [4300, 6700], [4500, 5000], [3800, 3500], [5500, -2000], [6200, -5000], [6300, -7500], [6450, -9550]] },
  { w: 6, pts: [[5500, -2000], [2000, -3000], [-1000, -3400], [-3600, -4300]] },
  { w: 7, pts: [[8000, 11200], [11000, 7000], [13800, 4200], [15000, 3200], [17800, 3600]] },
  { w: 6, pts: [[-9600, 3700], [-10800, 8000], [-12500, 12000], [-9000, 13400], [-6200, 13800]] },
  { w: 6, pts: [[-3600, -4300], [-3200, -8000], [-2700, -11000], [-2300, -13900]] },
];

export const NAVAID_SPECS = [
  // VORs
  { type: 'VORDME', id: 'TNB', name: 'Tenby', freq: 113.70, x: 3400, z: 4800, range: 74000, airport: null },
  { type: 'VORDME', id: 'PRY', name: 'Port Royal', freq: 116.40, x: -19200, z: 2600, range: 74000, airport: null },
  { type: 'VOR', id: 'KRA', name: 'Kraggen', freq: 115.60, x: 1500, z: -7500, range: 74000, airport: null },
  { type: 'VORDME', id: 'EIL', name: 'Eastisle', freq: 112.20, x: 35800, z: 8600, range: 60000, airport: null },
  // NDBs (kHz)
  { type: 'NDB', id: 'PK', name: 'Peak', freq: 341, x: 4700, z: -10600, range: 46000, airport: 'XPEK' },
  { type: 'NDB', id: 'EI', name: 'Eastisle', freq: 287, x: 32600, z: 8300, range: 46000, airport: 'XEIL' },
  { type: 'NDB', id: 'WF', name: 'Whitfield', freq: 404, x: 15000, z: 5200, range: 40000, airport: 'XWHT' },
  { type: 'NDB', id: 'GL', name: 'Gull', freq: 365, x: -7600, z: 14600, range: 30000, airport: 'XGUL' },
];
// ILS: airport, runway index, end, ident, freq
export const ILS_SPECS = [
  { airport: 'XTEN', rw: 0, end: 0, id: 'ITEN', freq: 110.30 },
  { airport: 'XINT', rw: 0, end: 0, id: 'IPRY', freq: 109.50, ndb: { id: 'PR', freq: 375 } },
  { airport: 'XINT', rw: 0, end: 1, id: 'IPRW', freq: 111.10 },
  { airport: 'XMIL', rw: 0, end: 0, id: 'IGAN', freq: 108.70 },
  { airport: 'XMIL', rw: 0, end: 1, id: 'IGNW', freq: 110.90 },
];

export const LANDMARKS = {
  lighthouses: [[-28900, 22000], [24400, 13400], [-11900, -24300], [39800, 9300]],
  mast: [9000, -6500],
  windfarm: [[19500, -9000], [20200, -8600], [20900, -8250], [21600, -7900], [18900, -9400], [22300, -7550], [18300, -9800], [23000, -7200]],
  harbor: [6900, 14600],
};

// ---------------------------------------------------------------------------------------------
export function frame(h) {
  const r = h * DEG;
  return { dx: Math.sin(r), dz: -Math.cos(r), rx: Math.cos(r), rz: Math.sin(r) };
}

// GSE / pushback garage (building type 'gse', sim/world/gse.js): roller-door bays along the front (−v, airside),
// office annex at the +u end. Shared with the pushback tug, which starts from / returns to the open bay.
export const GSE = { DOOR_W: 6.4, DOOR_H: 5.2, ANNEX_W: 7 };
export function gseBays(b) {
  const Wm = b.w - GSE.ANNEX_W, x0 = -b.w / 2;
  const n = b.bays || (Wm >= 22 ? 3 : 2);
  const xs = [];
  for (let i = 0; i < n; i++) xs.push(x0 + (Wm * (i + 0.5)) / n);
  return { xs, open: 0, doorZ: -b.d / 2 };
}

// Build concrete airport objects (contract format + internal data). macroAt(x,z) gives pre-flatten height.
export function buildAirports(gen) {
  const airports = [];
  for (const s of AIRPORT_SPECS) {
    const F = frame(s.heading);
    const toW = (u, v) => [s.x + F.dx * u + F.rx * v, s.z + F.dz * u + F.rz * v];
    const runways = s.runways.map((r) => {
      const hdg = r.hdg !== undefined ? r.hdg % 360 : s.heading;
      const [cx, cz] = toW(r.u, r.v);
      return { heading: hdg, length: r.length, width: r.width, ends: r.ends, surface: r.surface, cx, cz, spec: r };
    });
    // elevation: mean macro height along runways
    let sum = 0, n = 0;
    for (const r of runways) {
      const f = frame(r.heading);
      for (let t = -0.5; t <= 0.5; t += 0.1) {
        sum += gen.macroAt(r.cx + f.dx * r.length * t, r.cz + f.dz * r.length * t); n++;
      }
    }
    const elev = Math.max(s.elevMin, Math.round(sum / n));
    const paved = [], flatRects = [];
    const rect = (cx, cz, heading, length, width) => ({ cx, cz, heading, length, width });
    runways.forEach((r, i) => {
      paved.push({ kind: 'runway', ...rect(r.cx, r.cz, r.heading, r.length, r.width), top: elev + (r.surface === 'grass' ? 0.03 : 0.05), surface: r.surface, rw: r, index: i });
      flatRects.push(rect(r.cx, r.cz, r.heading, r.length + 300, r.width + 160));
    });
    for (const [u0, v0, u1, v1, w] of s.taxiways) {
      const du = u1 - u0, dv = v1 - v0, len = Math.hypot(du, dv);
      const [ax, az] = toW(u0, v0), [bx, bz] = toW(u1, v1);
      const hdg = (Math.atan2(bx - ax, -(bz - az)) / DEG + 360) % 360;
      paved.push({ kind: 'taxiway', ...rect((ax + bx) / 2, (az + bz) / 2, hdg, len + w, w), top: elev + 0.04, surface: 'asphalt' });
      flatRects.push(rect((ax + bx) / 2, (az + bz) / 2, hdg, len + w + 40, w + 50));
    }
    for (const [u0, u1, v0, v1] of s.aprons) {
      const [cx, cz] = toW((u0 + u1) / 2, (v0 + v1) / 2);
      paved.push({ kind: 'apron', ...rect(cx, cz, s.heading, u1 - u0, v1 - v0), top: elev + 0.03, surface: 'concrete' });
      flatRects.push(rect(cx, cz, s.heading, u1 - u0 + 60, v1 - v0 + 60));
    }
    for (const b of s.buildings) {
      const [cx, cz] = toW(b.u, b.v);
      flatRects.push(rect(cx, cz, s.heading, (b.w || 20) + 40, (b.d || 20) + 40));
    }
    // concrete forecourt in front of the GSE garage, joining it to the apron (the tug drives over it)
    for (const b of s.buildings) {
      if (b.type !== 'gse') continue;
      const [cx, cz] = toW(b.u, b.v - b.d / 2 - 9);
      paved.push({ kind: 'apron', ...rect(cx, cz, s.heading, b.w + 10, 18), top: elev + 0.03, surface: 'concrete' });
    }
    for (const g of s.grassAprons || []) {
      const [u0, u1, v0, v1] = g;
      const [cx, cz] = toW((u0 + u1) / 2, (v0 + v1) / 2);
      flatRects.push(rect(cx, cz, s.heading, u1 - u0 + 60, v1 - v0 + 60));
    }
    gen.addFlat(elev, flatRects, s.blend);
    const t = s.buildings.find((b) => b.type === 'tower');
    let towerPos;
    if (t) { const [x, z] = toW(t.u, t.v); towerPos = [x, elev + t.h + 2, z]; }
    else { const b = s.buildings[0]; const [x, z] = toW(b.u + 30, b.v + 20); towerPos = [x, elev + 8, z]; }
    const a = {
      id: s.id, name: s.name, x: s.x, z: s.z, elev, towerPos,
      runways: runways.map((r) => ({ heading: r.heading, length: r.length, width: r.width, ends: r.ends, surface: r.surface, cx: r.cx, cz: r.cz })),
      _spec: s, _rw: runways, _paved: paved, _toW: toW, _frame: F,
    };
    // pushback tug home: open GSE bay (world): door centre, outward unit vector (airside, −v), u axis
    const gb = s.buildings.find((b) => b.type === 'gse');
    if (gb) {
      const bays = gseBays(gb), lx = bays.xs[bays.open];
      const [dx, dz] = toW(gb.u + lx, gb.v + bays.doorZ);
      a.gse = { door: [dx, dz], out: [-F.rx, -F.rz], along: [F.dx, F.dz], depth: gb.d, elev };
    }
    let rad = 0;
    for (const p of paved) rad = Math.max(rad, Math.hypot(p.cx - s.x, p.cz - s.z) + Math.hypot(p.length, p.width) / 2);
    a._radius = rad + 50;
    airports.push(a);
  }
  return airports;
}

// Is (x,z) inside an oriented rectangle?
export function inRect(p, x, z, margin = 0) {
  const f = p._f || (p._f = frame(p.heading));
  const dx = x - p.cx, dz = z - p.cz;
  const u = dx * f.dx + dz * f.dz, v = dx * f.rx + dz * f.rz;
  return Math.abs(u) <= p.length / 2 + margin && Math.abs(v) <= p.width / 2 + margin;
}
