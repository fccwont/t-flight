// Small edits on AC3D (.ac) text, shared by the pack scripts (pack_sr22.mjs, pack_sf50pit.mjs).

// rewrites the vertices: f(object name, [x aft, y right, z up]) -> new point
export function mapAC(txt, f) {
  const L = txt.split(/\r?\n/); let name = '', loc = [0, 0, 0];
  for (let i = 0; i < L.length; i++) {
    const s = L[i];
    if (s.startsWith('OBJECT')) { name = ''; loc = [0, 0, 0]; } else if (s.startsWith('name ')) name = s.slice(6, -1);
    else if (s.startsWith('loc ')) loc = s.slice(4).trim().split(/\s+/).map(Number);
    else if (s.startsWith('numvert ')) {
      const n = +s.slice(8);
      for (let k = 1; k <= n; k++) { const v = L[i + k].trim().split(/\s+/).map(Number), p = f(name, [v[0] + loc[0], -(v[2] + loc[2]), v[1] + loc[1]]); L[i + k] = `${(p[0] - loc[0]).toFixed(6)} ${(p[2] - loc[1]).toFixed(6)} ${(-p[1] - loc[2]).toFixed(6)}`; }
      i += n;
    }
  }
  return L.join('\n');
}

// the flat list of leaf objects (texts from OBJECT poly to its kids line) of a file whose polys all hang on the world object
export function polys(txt) {
  const L = txt.split(/\r?\n/), at = []; L.forEach((s, i) => { if (s.startsWith('OBJECT')) at.push(i); });
  const head = L.slice(0, at[0]).join('\n'), out = [];
  at.forEach((a, k) => { const b = L.slice(a, at[k + 1] ?? L.length); while (b.length && !b.at(-1).trim()) b.pop(); if (!/^OBJECT poly/.test(b[0])) return; if (b.at(-1) !== 'kids 0') throw new Error('nested object in ' + b[1]); out.push({ name: (b.find((s) => s.startsWith('name ')) || 'name ""').slice(6, -1), text: b.join('\n') }); });
  return { head, list: out };
}
export const join = ({ head, list }) => `${head}\nOBJECT world\nkids ${list.length}\n${list.map((o) => o.text).join('\n')}\n`;
export const texOf = (o) => /^texture "?([^"\n]+)"?/m.exec(o.text)?.[1] || '';
