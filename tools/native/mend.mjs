// Puts into the packed recordings of the airliners what the recorder left out of the actions of their switches: how far a step goes
// ("factor") and whether a selector goes round at its ends.    node tools/native/mend.mjs a320 b779 ...
// (tools/native/capture.js writes both by now: only for files that were recorded before 29 December.)
import fs from 'node:fs';

const PIT = { b77f: 'b779' }, NORM = (p) => String(p).trim().replace(/^\/+/, '').replace(/\[0\]/g, '');
for (const id of process.argv.slice(2)) {
  const file = `native/data/packed/ac_${id}.tfc`, b = fs.readFileSync(`assets/models/${PIT[id] || id}_pit.glb`), glb = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
  const acts = new Map(); for (const q of glb.nodes) for (const a of q.extras?.fg || []) if (['pick', 'knob', 'slider'].includes(a.t)) { const k = `${q.extras.inst ?? ''}|${q.extras.obj ?? ''}|${a.t[0]}`; if (!acts.has(k)) acts.set(k, []); acts.get(k).push(a.act || []); }
  const f = fs.openSync(file, 'r'), size = fs.statSync(file).size, out = fs.openSync(file + '.new', 'w'), head = Buffer.alloc(8); let at = 0, changed = 0, lost = 0;
  while (at < size) {
    fs.readSync(f, head, 0, 8, at); const tag = head.toString('latin1', 0, 4), n = head.readUInt32LE(4) * 4; let data = null;
    if (tag === 'FGJS') {
      data = Buffer.alloc(n); fs.readSync(f, data, 0, n, at + 8); const l1 = data.readUInt32LE(0), name = data.toString('utf8', 4, 4 + l1), p2 = 4 + Math.ceil(l1 / 4) * 4, l2 = data.readUInt32LE(p2);
      if (name === 'cockpit') {
        const j = JSON.parse(data.toString('utf8', p2 + 4, p2 + 4 + l2));
        for (const [inst, obj, kind, list] of j.picks) {
          const all = acts.get(`${inst}|${obj}|${kind}`) || [], same = all.find((l) => l.length === list.length && l.every((a, i) => (a.b || []).length === list[i].b.length && String(a.btn ?? 0) === String(list[i].n) && a.b.every((x, k) => (x.cmd || '') === list[i].b[k].c && (x.p ? NORM(x.p) : '') === list[i].b[k].p)));
          if (!same) { if (list.length) lost++; continue; }
          same.forEach((a, i) => (a.b || []).forEach((x, k) => { const y = list[i].b[k]; if (x.step === undefined && x.f !== undefined) { y.s = +x.f; changed++; } if (x.wrap !== undefined) { y.w = String(x.wrap) === 'true' ? 1 : 2; changed++; } }));
        }
        const s = Buffer.from(JSON.stringify(j), 'utf8'), k = Math.ceil(s.length / 4) * 4; data = Buffer.concat([data.subarray(0, p2), Buffer.alloc(4 + k)]); data.writeUInt32LE(s.length, p2); s.copy(data, p2 + 4);
      }
    }
    if (data) { head.writeUInt32LE(data.length / 4, 4); fs.writeSync(out, head); fs.writeSync(out, data); } else { fs.writeSync(out, head); for (let o = 0; o < n; o += 1 << 26) { const x = Buffer.alloc(Math.min(1 << 26, n - o)); fs.readSync(f, x, 0, x.length, at + 8 + o); fs.writeSync(out, x); } }
    at += 8 + n;
  }
  fs.closeSync(f); fs.closeSync(out); fs.renameSync(file + '.new', file); console.log(`${id}: ${changed} filled in, ${lost} not found`);
}
