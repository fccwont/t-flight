// Minimal GeoTIFF / COG reader for the earth baker (no dependencies): little-endian classic TIFF, tiled or
// stripped, compression none / LZW / DEFLATE, predictor 1 / 2 / 3, sample formats uint8 / int16 / float32.
// Reads the full-resolution image (IFD 0) only.
import zlib from 'node:zlib';

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 };

export function readTiffHeader(buf) {
  if (buf.readUInt16LE(0) !== 0x4949) throw new Error('only little-endian TIFF supported');
  const magic = buf.readUInt16LE(2);
  const big = magic === 43;
  let ifd = big ? Number(buf.readBigUInt64LE(8)) : buf.readUInt32LE(4);
  const tags = {};
  const n = big ? Number(buf.readBigUInt64LE(ifd)) : buf.readUInt16LE(ifd);
  let p = ifd + (big ? 8 : 2);
  for (let i = 0; i < n; i++, p += big ? 20 : 12) {
    const tag = buf.readUInt16LE(p), type = buf.readUInt16LE(p + 2);
    const count = big ? Number(buf.readBigUInt64LE(p + 4)) : buf.readUInt32LE(p + 4);
    const sz = (TYPE_SIZE[type] || 1) * count;
    const inl = big ? 8 : 4;
    const off = sz <= inl ? p + (big ? 12 : 8) : (big ? Number(buf.readBigUInt64LE(p + 12)) : buf.readUInt32LE(p + 8));
    const vals = [];
    if (type === 2) { tags[tag] = buf.toString('latin1', off, off + count).replace(/\0+$/, ''); continue; }
    for (let k = 0; k < Math.min(count, 1 << 24); k++) {
      const o = off + k * (TYPE_SIZE[type] || 1);
      if (o + (TYPE_SIZE[type] || 1) > buf.length) break;
      vals.push(type === 3 ? buf.readUInt16LE(o) : type === 4 ? buf.readUInt32LE(o) : type === 16 ? Number(buf.readBigUInt64LE(o))
        : type === 12 ? buf.readDoubleLE(o) : type === 11 ? buf.readFloatLE(o) : type === 8 ? buf.readInt16LE(o) : buf.readUInt8(o));
    }
    tags[tag] = vals;
  }
  const g = (t, d) => (tags[t] ? tags[t][0] : d);
  return {
    tags, width: g(256), height: g(257), bits: g(258, 8), compression: g(259, 1), predictor: g(317, 1),
    spp: g(277, 1), sampleFormat: g(339, 1), tileW: g(322, 0), tileH: g(323, 0),
    offsets: tags[324] || tags[273], counts: tags[325] || tags[279], rowsPerStrip: g(278, 0),
    scale: tags[33550], tie: tags[33922], nodata: tags[42113] !== undefined ? parseFloat(tags[42113]) : null,
  };
}

function lzwDecode(input, expected) {
  const out = new Uint8Array(expected);
  let op = 0, bitPos = 0;
  const dict = new Array(4096);
  let dictLen = 258, codeLen = 9, prev = null;
  for (let i = 0; i < 256; i++) dict[i] = [i];
  const read = () => {
    let v = 0;
    for (let i = 0; i < codeLen; i++) {
      const byte = input[(bitPos + i) >> 3];
      v = (v << 1) | ((byte >> (7 - ((bitPos + i) & 7))) & 1);
    }
    bitPos += codeLen;
    return v;
  };
  while ((bitPos + codeLen) <= input.length * 8) {
    const code = read();
    if (code === 257) break;
    if (code === 256) { dictLen = 258; codeLen = 9; prev = null; continue; }
    let entry;
    if (code < dictLen) entry = dict[code];
    else if (prev) entry = prev.concat(prev[0]);
    else break;
    for (let i = 0; i < entry.length && op < expected; i++) out[op++] = entry[i];
    if (prev) { dict[dictLen++] = prev.concat(entry[0]); }
    prev = entry;
    if (dictLen + 1 >= (1 << codeLen) && codeLen < 12) codeLen++;
  }
  return out;
}

function decodeBlock(hdr, raw, w, h) {
  const bps = hdr.bits / 8, spp = hdr.spp, n = w * h * spp * bps;
  let data;
  if (hdr.compression === 1) data = new Uint8Array(raw.buffer, raw.byteOffset, raw.length);
  else if (hdr.compression === 8 || hdr.compression === 32946) data = new Uint8Array(zlib.inflateSync(raw));
  else if (hdr.compression === 5) data = lzwDecode(raw, n);
  else throw new Error('unsupported compression ' + hdr.compression);
  if (hdr.predictor === 2) {
    if (bps === 1) { for (let y = 0; y < h; y++) for (let x = spp; x < w * spp; x++) data[y * w * spp + x] = (data[y * w * spp + x] + data[y * w * spp + x - spp]) & 255; }
    else if (bps === 2) {
      const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) { const o = (y * w + x) * 2; dv.setUint16(o, (dv.getUint16(o, true) + dv.getUint16(o - 2, true)) & 0xffff, true); }
    }
  } else if (hdr.predictor === 3) {
    // floating point predictor: byte-wise horizontal differencing over byte planes
    const rowBytes = w * bps * spp, out = new Uint8Array(data.length);
    for (let y = 0; y < h; y++) {
      const o = y * rowBytes;
      for (let i = 1; i < rowBytes; i++) data[o + i] = (data[o + i] + data[o + i - 1]) & 255;
      for (let x = 0; x < w * spp; x++) for (let b = 0; b < bps; b++) out[o + x * bps + (bps - 1 - b)] = data[o + b * w * spp + x];
    }
    data = out;
  }
  return data;
}

// returns { width, height, data: typed array (Float32Array | Int16Array | Uint8Array), hdr }
export function readTiff(buf) {
  const hdr = readTiffHeader(buf);
  const { width: W, height: H } = hdr;
  const isF = hdr.sampleFormat === 3, bps = hdr.bits / 8;
  const out = isF ? new Float32Array(W * H) : bps === 2 ? (hdr.sampleFormat === 2 ? new Int16Array(W * H) : new Uint16Array(W * H)) : new Uint8Array(W * H);
  const put = (bytes, bw, bh, x0, y0) => {
    const view = isF ? new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bw * bh * 4))
      : bps === 2 ? new (hdr.sampleFormat === 2 ? Int16Array : Uint16Array)(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bw * bh * 2)) : bytes;
    for (let y = 0; y < bh; y++) {
      const yy = y0 + y;
      if (yy >= H) break;
      const n = Math.min(bw, W - x0);
      out.set(view.subarray(y * bw, y * bw + n), yy * W + x0);
    }
  };
  if (hdr.tileW) {
    const tx = Math.ceil(W / hdr.tileW), ty = Math.ceil(H / hdr.tileH);
    for (let i = 0; i < ty; i++) for (let j = 0; j < tx; j++) {
      const k = i * tx + j, off = hdr.offsets[k], cnt = hdr.counts[k];
      if (!cnt) continue;
      put(decodeBlock(hdr, buf.subarray(off, off + cnt), hdr.tileW, hdr.tileH), hdr.tileW, hdr.tileH, j * hdr.tileW, i * hdr.tileH);
    }
  } else {
    const rps = hdr.rowsPerStrip || H;
    for (let s = 0; s < hdr.offsets.length; s++) {
      const off = hdr.offsets[s], cnt = hdr.counts[s], rows = Math.min(rps, H - s * rps);
      put(decodeBlock(hdr, buf.subarray(off, off + cnt), W, rows), W, rows, 0, s * rps);
    }
  }
  return { width: W, height: H, data: out, hdr };
}

// Windowed read of a tiled TIFF through an async byte-range source: getRange(offset, length) -> Buffer.
// Returns the window [x0, x0+w) x [y0, y0+h) as a typed array (uint8 only needed for land cover, but generic).
export async function readTiffWindow(hdr, getRange, x0, y0, w, h) {
  const bps = hdr.bits / 8, isF = hdr.sampleFormat === 3;
  const out = isF ? new Float32Array(w * h) : bps === 2 ? new Int16Array(w * h) : new Uint8Array(w * h);
  const TW = hdr.tileW, TH = hdr.tileH, tx = Math.ceil(hdr.width / TW);
  const j0 = Math.floor(x0 / TW), j1 = Math.floor((x0 + w - 1) / TW), i0 = Math.floor(y0 / TH), i1 = Math.floor((y0 + h - 1) / TH);
  const jobs = [];
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) jobs.push([i, j]);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const [i, j] = jobs[next++];
      const k = i * tx + j, off = hdr.offsets[k], cnt = hdr.counts[k];
      if (!cnt) continue;
      const raw = await getRange(off, cnt);
      const bytes = decodeBlock(hdr, raw, TW, TH);
      const view = isF ? new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + TW * TH * 4))
        : bps === 2 ? new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + TW * TH * 2)) : bytes;
      const bx = j * TW, by = i * TH;
      const ya = Math.max(y0, by), yb = Math.min(y0 + h, by + TH), xa = Math.max(x0, bx), xb = Math.min(x0 + w, bx + TW);
      for (let y = ya; y < yb; y++) out.set(view.subarray((y - by) * TW + (xa - bx), (y - by) * TW + (xb - bx)), (y - y0) * w + (xa - x0));
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return out;
}
