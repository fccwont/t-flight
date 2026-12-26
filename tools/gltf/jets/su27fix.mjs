// Faults of the FlightGear Su-27SK / MiG-29 9-12 instruments put right in the converted cockpit (pit.edit of a config):
//   su27fix(doc)    SPO-15 lamps get one property each (sim/f22/su27props.js, liveRe), PNP distance drums turn in steps
const eq = (p) => ({ t: 'condition', k: [{ t: 'equals', k: [{ t: 'property', v: p }, { t: 'value', v: 1 }] }] });
export function su27fix(doc) {
  let n = 0; const S = 'mig29/instrumentation/SPO-15LM/', T = { P: 1, Z: 2, X: 3, H: 4, F: 5, C: 6 }; for (const nd of doc.getRoot().listNodes()) {
    const e = nd.getExtras(); if (!e?.fg || !e.obj) continue; let m, p = null; if ((m = /^SPO-15LM\.Threat([MS])([LR])(\d)$/.exec(e.obj))) p = `${S}lamp-${m[1]}${m[2]}${m[3]}`; else if ((m = /^SPO-15LM\.IzlType([PZXHFC])$/.exec(e.obj))) p = `${S}type-M${T[m[1]]}`; else if ((m = /^SPO-15LM\.IzlType(\d)$/.exec(e.obj))) p = `${S}type-S${m[1]}`;
    if (p) { nd.setExtras({ ...e, fg: e.fg.map((a) => (a.t === 'select' ? { ...a, cond: eq(p) } : a)) }); n++; }
    if ((m = /^PNP\.CN([123])$/.exec(e.obj))) { nd.setExtras({ ...e, fg: e.fg.map((a) => (a.t === 'rotate' ? { ...a, p: `mig29/instrumentation/PNP/km-digit${m[1]}`, f: 36 * Math.sign(a.f || 1), o: 0 } : a)) }); n++; }
  } console.log('su27fix:', n, 'parts'); return n;
}
