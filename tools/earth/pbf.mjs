// Minimal OpenStreetMap PBF reader (no dependencies): streams the file blob by blob, inflates with node:zlib and
// decodes PrimitiveBlocks (dense nodes, ways, relations) into plain callbacks. Only what the earth baker needs.
//   for await (const blk of blocks(file)) decodeBlock(blk, { node(id, lat, lon, tags), way(id, tags, refs), relation(id, tags, members) })
// tags: array [k, v, k, v, ...] of strings (decoded lazily per entity), refs: Float64Array of node ids.
import fs from 'node:fs';
import zlib from 'node:zlib';

class R {
  constructor(buf, pos = 0, end = buf.length) { this.b = buf; this.p = pos; this.e = end; }
  more() { return this.p < this.e; }
  varint() {
    const b = this.b;
    let x = b[this.p++];
    if (x < 128) return x;
    x &= 127;
    let s = 128, c;
    do { c = b[this.p++]; x += (c & 127) * s; s *= 128; } while (c >= 128);
    return x;
  }
  svarint() { const v = this.varint(); return v % 2 === 1 ? -(v + 1) / 2 : v / 2; }
  key() { const k = this.varint(); return [Math.floor(k / 8), k & 7]; }
  bytes() { const n = this.varint(); const s = this.p; this.p += n; return [s, s + n]; }
  skip(wt) {
    if (wt === 0) this.varint();
    else if (wt === 1) this.p += 8;
    else if (wt === 2) { const n = this.varint(); this.p += n; }
    else if (wt === 5) this.p += 4;
    else throw new Error('pbf: wire type ' + wt);
  }
}

function packed(b, [s, e], signed, delta) {
  const r = new R(b, s, e), out = [];
  let acc = 0;
  while (r.more()) { const v = signed ? r.svarint() : r.varint(); if (delta) { acc += v; out.push(acc); } else out.push(v); }
  return out;
}

// raw blobs: { type, data (inflated Buffer) }
export async function* blocks(file, { types = ['OSMData'] } = {}) {
  const fd = fs.openSync(file, 'r');
  const size = fs.fstatSync(fd).size;
  let off = 0;
  const hb = Buffer.alloc(4);
  try {
    while (off < size) {
      fs.readSync(fd, hb, 0, 4, off); off += 4;
      const hl = hb.readUInt32BE(0);
      const hdr = Buffer.alloc(hl); fs.readSync(fd, hdr, 0, hl, off); off += hl;
      let type = '', dsz = 0;
      const r = new R(hdr);
      while (r.more()) { const [f, wt] = r.key(); if (f === 1) { const [s, e] = r.bytes(); type = hdr.toString('utf8', s, e); } else if (f === 3) dsz = r.varint(); else r.skip(wt); }
      if (!types.includes(type)) { off += dsz; continue; }
      const blob = Buffer.alloc(dsz); fs.readSync(fd, blob, 0, dsz, off); off += dsz;
      const br = new R(blob);
      let data = null;
      while (br.more()) {
        const [f, wt] = br.key();
        if (f === 1) { const [s, e] = br.bytes(); data = blob.subarray(s, e); }
        else if (f === 3) { const [s, e] = br.bytes(); data = zlib.inflateSync(blob.subarray(s, e)); }
        else br.skip(wt);
      }
      yield { type, data, progress: off / size };
    }
  } finally { fs.closeSync(fd); }
}

// decode one OSMData block; cb.{node, way, relation} optional (skipped kinds are not decoded)
export function decodeBlock(buf, cb) {
  const r = new R(buf);
  const strings = [];
  let gran = 100, latOff = 0, lonOff = 0;
  const groups = [];
  while (r.more()) {
    const [f, wt] = r.key();
    if (f === 1) {
      const [s, e] = r.bytes(); const sr = new R(buf, s, e);
      while (sr.more()) { const [f2, w2] = sr.key(); if (f2 === 1) { const [a, b] = sr.bytes(); strings.push(buf.toString('utf8', a, b)); } else sr.skip(w2); }
    } else if (f === 2) groups.push(r.bytes());
    else if (f === 17) gran = r.varint();
    else if (f === 19) latOff = r.varint();
    else if (f === 20) lonOff = r.varint();
    else r.skip(wt);
  }
  const LAT = (v) => 1e-9 * (latOff + gran * v), LON = (v) => 1e-9 * (lonOff + gran * v);
  for (const [gs, ge] of groups) {
    const g = new R(buf, gs, ge);
    while (g.more()) {
      const [f, wt] = g.key();
      if (f === 2 && cb.node) {
        const [s, e] = g.bytes(); const d = new R(buf, s, e);
        let ids = null, lats = null, lons = null, kv = null;
        while (d.more()) {
          const [f2, w2] = d.key();
          if (f2 === 1) ids = packed(buf, d.bytes(), true, true);
          else if (f2 === 8) lats = packed(buf, d.bytes(), true, true);
          else if (f2 === 9) lons = packed(buf, d.bytes(), true, true);
          else if (f2 === 10) kv = packed(buf, d.bytes(), false, false);
          else d.skip(w2);
        }
        if (!ids) continue;
        let k = 0;
        for (let i = 0; i < ids.length; i++) {
          let tags = null;
          if (kv) {
            while (k < kv.length && kv[k] !== 0) { (tags || (tags = [])).push(strings[kv[k]], strings[kv[k + 1]]); k += 2; }
            k++;
          }
          cb.node(ids[i], LAT(lats[i]), LON(lons[i]), tags);
        }
      } else if (f === 1 && cb.node) {
        const [s, e] = g.bytes(); const d = new R(buf, s, e);
        let id = 0, lat = 0, lon = 0, keys = [], vals = [];
        while (d.more()) {
          const [f2, w2] = d.key();
          if (f2 === 1) id = d.svarint(); else if (f2 === 2) keys = packed(buf, d.bytes()); else if (f2 === 3) vals = packed(buf, d.bytes());
          else if (f2 === 8) lat = d.svarint(); else if (f2 === 9) lon = d.svarint(); else d.skip(w2);
        }
        const tags = keys.length ? keys.flatMap((kk, i) => [strings[kk], strings[vals[i]]]) : null;
        cb.node(id, LAT(lat), LON(lon), tags);
      } else if (f === 3 && cb.way) {
        const [s, e] = g.bytes(); const d = new R(buf, s, e);
        let id = 0, keys = null, vals = null, refs = null;
        while (d.more()) {
          const [f2, w2] = d.key();
          if (f2 === 1) id = d.varint(); else if (f2 === 2) keys = d.bytes(); else if (f2 === 3) vals = d.bytes(); else if (f2 === 8) refs = d.bytes(); else d.skip(w2);
        }
        const tagsFn = () => { if (!keys) return []; const K = packed(buf, keys), V = packed(buf, vals); return K.flatMap((kk, i) => [strings[kk], strings[V[i]]]); };
        cb.way(id, tagsFn, () => (refs ? packed(buf, refs, true, true) : []));
      } else if (f === 4 && cb.relation) {
        const [s, e] = g.bytes(); const d = new R(buf, s, e);
        let id = 0, keys = null, vals = null, roles = null, mem = null, types = null;
        while (d.more()) {
          const [f2, w2] = d.key();
          if (f2 === 1) id = d.varint(); else if (f2 === 2) keys = d.bytes(); else if (f2 === 3) vals = d.bytes();
          else if (f2 === 8) roles = d.bytes(); else if (f2 === 9) mem = d.bytes(); else if (f2 === 10) types = d.bytes(); else d.skip(w2);
        }
        const tags = keys ? (() => { const K = packed(buf, keys), V = packed(buf, vals); return K.flatMap((kk, i) => [strings[kk], strings[V[i]]]); })() : [];
        cb.relation(id, tags, () => {
          const ro = roles ? packed(buf, roles) : [], m = mem ? packed(buf, mem, true, true) : [], t = types ? packed(buf, types) : [];
          return m.map((ref, i) => ({ ref, type: t[i], role: strings[ro[i]] }));
        });
      } else g.skip(wt);
    }
  }
}

export const tagMap = (arr) => { const o = {}; for (let i = 0; i < arr.length; i += 2) o[arr[i]] = arr[i + 1]; return o; };
