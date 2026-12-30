// Records one whole frame of the browser game for the native program: every graphics object (buffers, textures, programs, targets) and
// every graphics call in its order. Goes into the page before its own scripts (INJECT=tools/native/capture.js with tools/gpuperf.js);
//   await __capture('name')   writes _dbg/out/name.000, .001, ... ; tools/native/join.mjs makes one file of them (format: there)
(() => {
  const P = WebGL2RenderingContext.prototype, raw = {}, about = new WeakMap(), locs = new WeakMap();
  for (const k of Object.getOwnPropertyNames(P)) { const d = Object.getOwnPropertyDescriptor(P, k); if (typeof d.value === 'function') raw[k] = d.value; }
  const info = (o) => { let i = about.get(o); if (!i) about.set(o, (i = {})); return i; };
  let unit = 0, rec = null, snap = null, G = null;
  const bound = {}; // 'unit:target' -> texture
  const at = { fbDraw: null, fbRead: null, rb: null, vao: null, prog: null, buf: {} };
  const wrap = (name, before) => { P[name] = function (...a) { if (!G && this.canvas?.id === 'view') G = this; if (this === G) before(a, this); return raw[name].apply(this, a); }; };
  const tex = (target) => bound[unit + ':' + (target >= 0x8515 && target <= 0x851a ? 0x8513 : target)];

  // ---- the recorder ----
  class Out { // growing list of 32 bit words
    constructor() { this.b = new Uint32Array(1 << 16); this.f = new Float32Array(this.b.buffer); this.n = 0; }
    room(k) { if (this.n + k > this.b.length) { const b = new Uint32Array(Math.max(this.b.length * 2, this.n + k)); b.set(this.b); this.b = b; this.f = new Float32Array(b.buffer); } }
    i(...v) { this.room(v.length); for (const x of v) this.b[this.n++] = x; }
    fl(...v) { this.room(v.length); for (const x of v) this.f[this.n++] = x; }
    done() { return this.b.slice(0, this.n); }
  }
  class Rec {
    constructor(gl) { this.gl = gl; this.o = new Out(); this.ids = new Map(); this.list = { tex: [], buf: [], prog: [], vao: [], fbo: [], rb: [] }; this.calls = 0; this.other = {}; this.changed = new Map(); this.nodes = new Map(); this.mats = new Map(); this.cams = []; this.lastCam = new Map(); this.inside = false; }
    id(kind, obj) { if (!obj) return 0; let i = this.ids.get(obj); if (!i) { this.list[kind].push(obj); this.ids.set(obj, (i = this.list[kind].length)); if (kind === 'prog') this.program(obj); } return i; }
    program(p) { // its uniforms as they are before this frame touches them
      const gl = this.gl, I = info(p), n = raw.getProgramParameter.call(gl, p, gl.ACTIVE_UNIFORMS);
      I.u = []; I.byName = new Map();
      for (let k = 0; k < n; k++) {
        const a = raw.getActiveUniform.call(gl, p, k); if (!a) continue;
        const base = a.name.replace(/\[0\]$/, '');
        for (let e = 0; e < a.size; e++) {
          const name = a.size > 1 || a.name.endsWith('[0]') ? `${base}[${e}]` : a.name, l = raw.getUniformLocation.call(gl, p, name);
          if (!l) continue; // (in a uniform block)
          const u = { name, type: a.type, v: raw.getUniform.call(gl, p, l), i: I.u.length };
          I.byName.set(name, u); if (e === 0) I.byName.set(base, u); I.u.push(u);
        }
      }
      I.attribs = []; const m = raw.getProgramParameter.call(gl, p, gl.ACTIVE_ATTRIBUTES);
      for (let k = 0; k < m; k++) { const a = raw.getActiveAttrib.call(gl, p, k), l = raw.getAttribLocation.call(gl, p, a.name); if (l >= 0) I.attribs.push([a.name, l]); }
    }
    op(code, ...v) { this.calls++; this.o.i(code, v.length, ...v); }
    opf(code, ...v) { this.calls++; this.o.i(code, v.length); this.o.fl(...v); }
  }
  const CAPS = [0x0be2, 0x0b71, 0x0b44, 0x0c11, 0x0b90, 0x8037, 0x809e]; // blend, depth, cull, scissor, stencil, polygon offset, alpha to coverage
  const OPS = { useProgram: 1, bindVertexArray: 2, activeTexture: 3, bindTexture: 4, uniform: 5, drawArrays: 6, drawElements: 7, drawArraysInstanced: 8, drawElementsInstanced: 9, multiElements: 10, enable: 11, disable: 12, depthFunc: 13,
    depthMask: 14, colorMask: 15, blendFuncSeparate: 16, blendEquationSeparate: 17, cullFace: 18, frontFace: 19, polygonOffset: 20, viewport: 21, scissor: 22, clearColor: 23, clearDepth: 24, clearStencil: 25, clear: 26,
    bindFramebuffer: 27, blitFramebuffer: 28, invalidateFramebuffer: 29, drawBuffers: 30, readBuffer: 31, generateMipmap: 32, clipControl: 33, blendColor: 34, vertexAttrib: 35, clearBufferfv: 36, clearBufferfi: 37, stencilFunc: 38,
    stencilOp: 39, stencilMask: 40, multiArrays: 41, bindUniformBlock: 42, object: 43 };

  wrap('activeTexture', ([u], gl) => { unit = u - gl.TEXTURE0; rec?.op(OPS.activeTexture, unit); });
  wrap('bindTexture', ([t, o]) => { bound[unit + ':' + t] = o; if (o) info(o).target ??= t; rec?.op(OPS.bindTexture, t, rec.id('tex', o)); });
  wrap('texStorage2D', ([t, levels, f, w, h]) => { const o = tex(t); if (o) Object.assign(info(o), { levels, f, w, h, d: 1 }); });
  wrap('texStorage3D', ([t, levels, f, w, h, d]) => { const o = tex(t); if (o) Object.assign(info(o), { levels, f, w, h, d }); });
  wrap('texImage2D', (a) => { const o = tex(a[0]); if (!o) return; const i = info(o); if (a[1] === 0) { const s = a[5]; Object.assign(i, a.length >= 9 ? { f: a[2], w: a[3], h: a[4], ft: a[6], ty: a[7] } : { f: a[2], w: s?.videoWidth || s?.width, h: s?.videoHeight || s?.height, ft: a[3], ty: a[4] }, { d: 1, levels: 1 }); } else i.levels = Math.max(i.levels || 1, a[1] + 1); });
  wrap('texImage3D', (a) => { const o = tex(a[0]); if (o && a[1] === 0) Object.assign(info(o), { f: a[2], w: a[3], h: a[4], d: a[5], levels: 1 }); });
  wrap('compressedTexImage2D', (a) => { const o = tex(a[0]); if (!o) return; const i = info(o); if (a[1] === 0) Object.assign(i, { f: a[2], w: a[3], h: a[4], d: 1, levels: 1 }); else i.levels = Math.max(i.levels || 1, a[1] + 1); if (a[0] === 0x0de1 && a[6]?.length) (i.c ??= [])[a[1]] = { w: a[3], h: a[4], data: a[6] }; });
  wrap('compressedTexSubImage2D', (a) => { const o = tex(a[0]); if (o && a[2] === 0 && a[3] === 0 && a[7]?.length) (info(o).c ??= [])[a[1]] = { w: a[4], h: a[5], data: a[7] }; });
  wrap('generateMipmap', ([t]) => { const o = tex(t); if (o) info(o).mips = true; rec?.op(OPS.generateMipmap, t); });
  wrap('bindRenderbuffer', ([, o]) => { at.rb = o; });
  wrap('renderbufferStorage', ([, f, w, h]) => { if (at.rb) Object.assign(info(at.rb), { f, w, h, s: 0 }); });
  wrap('renderbufferStorageMultisample', ([, s, f, w, h]) => { if (at.rb) Object.assign(info(at.rb), { f, w, h, s }); });
  const fb = (t) => (t === 0x8ca8 ? at.fbRead : at.fbDraw);
  wrap('bindFramebuffer', ([t, o]) => { if (t !== 0x8ca8) at.fbDraw = o; if (t !== 0x8ca9) at.fbRead = o; rec?.op(OPS.bindFramebuffer, t, rec.id('fbo', o)); });
  wrap('framebufferTexture2D', ([t, a, tt, o, l]) => { const f = fb(t); if (o && l > 0) info(o).own = true; if (f) (info(f).att ??= {})[a] = o ? { kind: 1, o, l, layer: tt === 0x0de1 ? -1 : tt - 0x8515, tt } : null; });
  wrap('framebufferTextureLayer', ([t, a, o, l, layer]) => { const f = fb(t); if (o && l > 0) info(o).own = true; if (f) (info(f).att ??= {})[a] = o ? { kind: 1, o, l, layer, tt: 0 } : null; });
  wrap('framebufferRenderbuffer', ([t, a, , o]) => { const f = fb(t); if (f) (info(f).att ??= {})[a] = o ? { kind: 2, o, l: 0, layer: -1, tt: 0 } : null; });
  wrap('drawBuffers', ([l]) => { if (at.fbDraw) info(at.fbDraw).draw = [...l]; rec?.op(OPS.drawBuffers, ...l); });
  wrap('readBuffer', ([b]) => rec?.op(OPS.readBuffer, b));
  wrap('shaderSource', ([s, text]) => { info(s).text = text; });
  wrap('attachShader', ([p, s], gl) => { info(p)[raw.getShaderParameter.call(gl, s, gl.SHADER_TYPE) === gl.VERTEX_SHADER ? 'vs' : 'fs'] = info(s).text; });
  P.getUniformLocation = function (p, name) { const l = raw.getUniformLocation.call(this, p, name); if (l) locs.set(l, name); return l; };
  wrap('useProgram', ([p]) => { at.prog = p; if (p) rec?.op(OPS.useProgram, rec.id('prog', p)); });
  wrap('bindVertexArray', ([o]) => { at.vao = o; rec?.op(OPS.bindVertexArray, rec.id('vao', o)); });
  // uniforms: kind = 1..4 floats, 11..14 ints, 21..24 unsigned, 32..34 matrices
  const uni = (name, kind, comps, list) => wrap(name, (a) => {
    if (snap && a[0]) snap.uniform(kind, comps, a, list);
    if (!rec || !a[0]) return;
    const I = info(at.prog), u = I.byName.get(locs.get(a[0])); if (!u) return;
    const v = kind >= 30 ? a[2] : list ? a[1] : a.slice(1), n = v.length ?? 1, o = rec.o, data = n === undefined ? [v] : v; let s = rec.changed.get(at.prog); if (!s) rec.changed.set(at.prog, (s = new Set()));
    for (let k = 0; k < Math.max(1, n / comps); k++) s.add(u.i + k);
    rec.calls++; o.i(OPS.uniform, 3 + n, u.i, kind, n / comps);
    if (kind >= 10 && kind < 30) o.i(...data); else o.fl(...data);
  });
  for (let c = 1; c <= 4; c++) {
    uni(`uniform${c}f`, c, c, false); uni(`uniform${c}fv`, c, c, true); uni(`uniform${c}i`, 10 + c, c, false); uni(`uniform${c}iv`, 10 + c, c, true); uni(`uniform${c}ui`, 20 + c, c, false); uni(`uniform${c}uiv`, 20 + c, c, true);
    if (c > 1) uni(`uniformMatrix${c}fv`, 30 + c, c * c, true);
  }
  wrap('drawArrays', (a) => { if (snap?.on) snap.draw(OPS.drawArrays, a); if (rec) { if (!rec.inside) rec.other.outside = (rec.other.outside || 0) + 1; rec.op(OPS.drawArrays, ...a); } }); wrap('drawElements', (a) => { if (snap?.on) snap.draw(OPS.drawElements, a); if (rec) { if (!rec.inside) rec.other.outside = (rec.other.outside || 0) + 1; rec.op(OPS.drawElements, ...a); } });
  wrap('drawArraysInstanced', (a) => { if (snap?.on) snap.draw(OPS.drawArraysInstanced, a); if (rec) { if (!rec.inside) rec.other.outside = (rec.other.outside || 0) + 1; rec.op(OPS.drawArraysInstanced, ...a); } }); wrap('drawElementsInstanced', (a) => { if (snap?.on) snap.draw(OPS.drawElementsInstanced, a); if (rec) { if (!rec.inside) rec.other.outside = (rec.other.outside || 0) + 1; rec.op(OPS.drawElementsInstanced, ...a); } });
  const st = (code, ...v) => { rec?.op(code, ...v); snap?.M.set(code, [code, v]); };
  for (const k of ['depthFunc', 'cullFace', 'frontFace']) wrap(k, (a) => st(OPS[k], ...a));
  for (const k of ['clear', 'stencilMask', 'clearStencil']) wrap(k, (a) => rec?.op(OPS[k], ...a));
  for (const k of ['enable', 'disable']) wrap(k, ([c]) => { rec?.op(OPS[k], c); if (CAPS.includes(c)) snap?.M.set(c, [OPS[k], [c]]); });
  wrap('depthMask', ([b]) => st(OPS.depthMask, +b)); wrap('colorMask', (a) => st(OPS.colorMask, ...a.map(Number)));
  wrap('blendFunc', ([s, d]) => st(OPS.blendFuncSeparate, s, d, s, d)); wrap('blendFuncSeparate', (a) => st(OPS.blendFuncSeparate, ...a));
  wrap('blendEquation', ([e]) => st(OPS.blendEquationSeparate, e, e)); wrap('blendEquationSeparate', (a) => st(OPS.blendEquationSeparate, ...a));
  for (const k of ['polygonOffset', 'clearColor', 'clearDepth', 'blendColor']) wrap(k, (a) => { rec?.opf(OPS[k], ...a); if (k === 'polygonOffset') snap?.M.set(OPS[k], [OPS[k], a, true]); });
  wrap('viewport', (a) => rec?.op(OPS.viewport, ...a)); wrap('scissor', (a) => rec?.op(OPS.scissor, ...a));
  wrap('stencilFunc', (a) => rec?.op(OPS.stencilFunc, ...a)); wrap('stencilOp', (a) => rec?.op(OPS.stencilOp, ...a));
  wrap('blitFramebuffer', (a) => rec?.op(OPS.blitFramebuffer, ...a)); wrap('invalidateFramebuffer', ([t, l]) => rec?.op(OPS.invalidateFramebuffer, t, ...l));
  wrap('clearBufferfv', ([b, i, v]) => { if (rec) { rec.calls++; rec.o.i(OPS.clearBufferfv, 2 + v.length, b, i); rec.o.fl(...v); } });
  wrap('clearBufferfi', ([b, i, d, s]) => { if (rec) { rec.calls++; rec.o.i(OPS.clearBufferfi, 4, b, i); rec.o.fl(d); rec.o.i(s); } });
  for (let c = 1; c <= 4; c++) { wrap(`vertexAttrib${c}fv`, ([i, v]) => { if (rec) { rec.calls++; rec.o.i(OPS.vertexAttrib, 5, i); rec.o.fl(v[0], c > 1 ? v[1] : 0, c > 2 ? v[2] : 0, c > 3 ? v[3] : 1); } }); }
  for (const k of ['texSubImage2D', 'texSubImage3D', 'bufferSubData', 'bufferData', 'copyTexSubImage2D', 'bindBufferBase', 'bindBufferRange', 'uniformBlockBinding', 'bindSampler', 'copyBufferSubData', 'beginTransformFeedback', 'readPixels']) wrap(k, (a) => { if (rec) { rec.other[k] = (rec.other[k] || 0) + 1; } });
  const ext = raw.getExtension;
  P.getExtension = function (name) {
    const e = ext.call(this, name); if (!e || e.__seen) return e;
    if (name === 'WEBGL_multi_draw') {
      e.__seen = true; const f = e.multiDrawElementsWEBGL, h = e.multiDrawArraysWEBGL;
      e.multiDrawElementsWEBGL = function (mode, counts, co, type, offs, oo, n) { const L = [mode, type, n, ...Array.from(counts).slice(co, co + n), ...Array.from(offs).slice(oo, oo + n)]; if (snap?.on) snap.draw(OPS.multiElements, L); rec?.op(OPS.multiElements, ...L); return f.apply(this, arguments); };
      e.multiDrawArraysWEBGL = function (mode, firsts, fo, counts, co, n) { const L = [mode, n, ...Array.from(firsts).slice(fo, fo + n), ...Array.from(counts).slice(co, co + n)]; if (snap?.on) snap.draw(OPS.multiArrays, L); rec?.op(OPS.multiArrays, ...L); return h.apply(this, arguments); };
    }
    if (name === 'EXT_clip_control') { e.__seen = true; const f = e.clipControlEXT; e.clipControlEXT = function (o, d) { rec?.op(OPS.clipControl, o, d); return f.call(this, o, d); }; }
    return e;
  };

  // ---- three.js' side: the node and the camera every draw belongs to ----
  // transparent 1, both sides in two goes 2; order within the scene and of the group (thousandths)
  const order = (o, m) => { let g = o; while (g && !(g.isGroup && g.renderOrder)) g = g.parent; return [(m.transparent ? 1 : 0) | (m.transparent && m.side === 2 && !m.forceSinglePass ? 2 : 0), Math.round(o.renderOrder * 1000), Math.round((g?.renderOrder || 0) * 1000)]; };
  const watch = (R) => {
    const direct = R.renderBufferDirect;
    R.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
      if (snap?.live && snap.belongs(object)) { snap.on = true; snap.what = [camera, object, material]; try { return direct.apply(this, arguments); } finally { snap.on = false; } }
      if (!rec) return direct.apply(this, arguments);
      rec.op(OPS.object, rec.node(object), rec.cam(camera), rec.mat(material), ...order(object, material)); rec.inside = true;
      try { return direct.apply(this, arguments); } finally { rec && (rec.inside = false); }
    };
    return () => { R.renderBufferDirect = direct; };
  };
  Object.assign(Rec.prototype, {
    node(o) { let i = this.nodes.get(o); if (i === undefined) { if (o.parent) this.node(o.parent); i = this.nodes.size; this.nodes.set(o, i); } return i; }, // (parents come before their children)
    mat(m) { let i = this.mats.get(m); if (i === undefined) this.mats.set(m, (i = this.mats.size)); return i; },
    cam(c) { // the same camera can be used with several near planes in one frame: every state is a camera of its own
      const now = [...c.matrixWorldInverse.elements, ...c.projectionMatrix.elements], k = this.lastCam.get(c); if (k !== undefined && this.cams[k].v.every((x, i) => x === now[i])) return k;
      this.cams.push({ v: now, name: c.name || c.type, node: c.parent ? this.node(c) : -1, near: c.near, far: c.far }); this.lastCam.set(c, this.cams.length - 1); return this.cams.length - 1;
    },
  });

  // ---- a part of the scene on its own (an aircraft with its cockpit): with every draw of it goes all it needs, so that nothing depends on the rest of the frame ----
  const TYPES = { 0x1406: [1, 1], 0x8b50: [2, 2], 0x8b51: [3, 3], 0x8b52: [4, 4], 0x8b5a: [32, 4], 0x8b5b: [33, 9], 0x8b5c: [34, 16], 0x1405: [21, 1], 0x8dc6: [22, 2], 0x8dc7: [23, 3], 0x8dc8: [24, 4], 0x8b53: [12, 2], 0x8b54: [13, 3], 0x8b55: [14, 4], 0x8b57: [12, 2], 0x8b58: [13, 3], 0x8b59: [14, 4] };
  const SAMPLER = (t) => ([0x8b5e, 0x8b62, 0x8dca, 0x8dd2].includes(t) ? 0x0de1 : [0x8b5f, 0x8dcb, 0x8dd3].includes(t) ? 0x806f : [0x8b60, 0x8dc5, 0x8dcc, 0x8dd4].includes(t) ? 0x8513 : [0x8dc1, 0x8dc4, 0x8dcf, 0x8dd7].includes(t) ? 0x8c1a : 0);
  const WORLDLY = /^(directionalShadowMap|spotShadowMap|pointShadowMap|envMap|dfgLUT|uWeather)/; // pictures that belong to the world: only their names are kept
  class Snap {
    constructor(gl, root) { this.gl = gl; this.r = new Rec(gl); this.root = root; this.mine = new Map(); this.M = new Map(); this.on = this.live = this.wait = false; this.r.pics = []; this.r.worldTex = new Map(); }
    belongs(o) { let v = this.mine.get(o); if (v === undefined) this.mine.set(o, (v = o === this.root || !!(o.parent && this.belongs(o.parent)))); return v; }
    begin() { // a new picture: the state as it is now
      const gl = this.gl, g = (p) => raw.getParameter.call(gl, p), n = (p) => +g(p), st = (k, code, v, fl) => this.M.set(k, [code, v, fl]);
      this.M = new Map(); for (const c of CAPS) st(c, raw.isEnabled.call(gl, c) ? OPS.enable : OPS.disable, [c]);
      st(OPS.depthFunc, OPS.depthFunc, [n(gl.DEPTH_FUNC)]); st(OPS.depthMask, OPS.depthMask, [n(gl.DEPTH_WRITEMASK)]); st(OPS.colorMask, OPS.colorMask, g(gl.COLOR_WRITEMASK).map(Number));
      st(OPS.blendFuncSeparate, OPS.blendFuncSeparate, [n(gl.BLEND_SRC_RGB), n(gl.BLEND_DST_RGB), n(gl.BLEND_SRC_ALPHA), n(gl.BLEND_DST_ALPHA)]); st(OPS.blendEquationSeparate, OPS.blendEquationSeparate, [n(gl.BLEND_EQUATION_RGB), n(gl.BLEND_EQUATION_ALPHA)]);
      st(OPS.cullFace, OPS.cullFace, [n(gl.CULL_FACE_MODE)]); st(OPS.frontFace, OPS.frontFace, [n(gl.FRONT_FACE)]); st(OPS.polygonOffset, OPS.polygonOffset, [n(gl.POLYGON_OFFSET_FACTOR), n(gl.POLYGON_OFFSET_UNITS)], true);
      this.r.o = new Out(); this.last = new Map(); this.sent = new Map(); this.units = new Map(); this.prog = this.vao = null; this.count = 0;
    }
    groups(p, I) { // its values, lists as one
      I.g = []; I.gOf = new Map();
      for (const u of I.u) {
        const m = /^(.*)\[(\d+)\]$/.exec(u.name), last = I.g[I.g.length - 1], [kind, comps] = TYPES[u.type] || [11, 1], v = u.v === null ? new Array(comps).fill(0) : typeof u.v === 'number' || typeof u.v === 'boolean' ? [+u.v] : Array.from(u.v, Number);
        if (m && +m[2] > 0 && last && last.base === m[1] && last.n === +m[2]) { last.data.push(...v); last.n++; I.gOf.set(u.i, last); continue; }
        const g = { base: m ? m[1] : u.name, i: u.i, n: 1, kind, comps, data: v, ver: 1, tex: SAMPLER(u.type) }; I.g.push(g); I.gOf.set(u.i, g);
      }
    }
    uniform(kind, comps, a, list) {
      const I = info(at.prog); if (!I.g) return; const u = I.byName.get(locs.get(a[0])); if (!u) return;
      const g = I.gOf.get(u.i), off = (u.i - g.i) * g.comps, v = kind >= 30 ? a[2] : list ? a[1] : a.slice(1); if (v.length === undefined) g.data[off] = +v; else for (let k = 0; k < v.length; k++) g.data[off + k] = +v[k]; g.ver++;
    }
    draw(code, a) {
      const r = this.r, o = r.o, p = at.prog, I = info(p), [camera, object, material] = this.what, id = r.id('prog', p); if (!I.g) this.groups(p, I); this.count++;
      r.op(OPS.object, r.node(object), r.cam(camera), r.mat(material), ...order(object, material));
      for (const [k, w] of this.M) { const l = this.last.get(k); if (l && l[0] === w[0] && l[1].length === w[1].length && l[1].every((x, i) => x === w[1][i])) continue; this.last.set(k, w); if (w[2]) r.opf(w[0], ...w[1]); else r.op(w[0], ...w[1]); }
      if (this.prog !== p) { this.prog = p; r.op(OPS.useProgram, id); }
      let sent = this.sent.get(p); if (!sent) this.sent.set(p, (sent = new Map()));
      for (const g of I.g) {
        const l = sent.get(g); if (l && l.ver === g.ver) continue; if (l && g.data.every((x, i) => x === l.data[i])) { l.ver = g.ver; continue; } sent.set(g, { ver: g.ver, data: g.data.slice() });
        o.i(OPS.uniform, 3 + g.data.length, g.i, g.kind, g.n); if (g.kind >= 10 && g.kind < 30) o.i(...g.data); else o.fl(...g.data);
      }
      for (const g of I.g) if (g.tex) for (const u of g.data) {
        const key = u + ':' + g.tex, t = bound[key] || null; if (this.units.get(key) === t) continue; this.units.set(key, t); const i = r.id('tex', t); if (t) info(t).target ??= g.tex;
        if (i && WORLDLY.test(g.base) && !r.worldTex.has(i)) r.worldTex.set(i, `${g.base}${/\[/.test(I.u[g.i].name) ? `[${g.data.indexOf(u)}]` : ''}`); r.op(OPS.activeTexture, u); r.op(OPS.bindTexture, g.tex, i);
      }
      if (this.vao !== at.vao) { this.vao = at.vao; r.op(OPS.bindVertexArray, r.id('vao', at.vao)); }
      r.op(code, ...a);
    }
  }
  // await __aircraft(name, [[picture, async () => { sets the scene }], ...]): the aircraft from outside (cockpit included), from inside ...
  window.__aircraft = async (name, pictures) => {
    let force = null; const civil = isCivil(), gl = G, S = window.sim, ac = S.ac, c = S.composer, render = c.render; let turns = 0; S.camera.name = 'main'; if (S.world.sun) S.world.sun.shadow.camera.name = 'near'; if (S.lod) S.lod.enabled = false;
    snap = new Snap(gl, ac.root); const unwatch = watch(S.renderer), r = snap.r, au = ac.update; const fm = S.fm, P = [...fm.pos], Q = [...fm.q]; ac.update = function (dt, s) { P.forEach((v, i) => { fm.pos[i] = v; fm.vel[i] = 0; fm.w[i] = 0; }); Q.forEach((v, i) => { fm.q[i] = v; }); s.camDist = Math.min(s.camDist ?? 0, 5); window.__state = s; const w = au.call(this, dt, s); if (force) showAll(ac.root, force); return w; }; // (it stands still: both pictures and the places of the nodes belong together)
    c.render = function (dt) { if (snap.wait) { snap.begin(); snap.live = true; } render.call(this, dt); if (snap.wait) { snap.live = snap.wait = false; r.pics.push([snap.name, r.o, snap.count]); } turns++; };
    const frames = async (n) => { for (let t = turns; turns < t + n;) await task(); };
    if (civil) { await frames(5); r.rig = civilRig(r); r.lights = []; force = r.rig.shy.concat(decksOf(deckOfPage()).flatMap((D) => D.live.filter((L) => !L.bi).flatMap((L) => [L.root, L.node]).filter((o) => o?.isObject3D))); const m = S.mc; if (m?.update) { const mu = m.update; m.update = function (...a) { const w = mu.apply(this, a); showAll(ac.root, force); return w; }; } console.log('capture: levers ' + r.rig.out.map((d) => `${d.name} ${d.nodes.length}/${d.tints.length}`).join(', ')); }
    for (const [what, set] of pictures) {
      await set(); await frames(30); const shown = []; ac.root.traverse((o) => { shown.push([o, o.frustumCulled]); o.frustumCulled = false; }); await frames(2);
      snap.name = what; snap.wait = true; await frames(2); if (civil) r.lights.push([what, lampsNow(r)]); for (const [o, f] of shown) o.frustumCulled = f;
    }
    c.render = render; unwatch(); ac.update = au; S.renderer.setAnimationLoop(null); snap = null; ac.root.traverse((o) => { r.node(o); }); const tex = (t) => t && r.id('tex', S.renderer.properties.get(t).__webglTexture); tex(ac.cockpit?.rigX?.skeleton?.boneTexture); for (const R of [ac.rig, ac.cockpit?.rig]) if (R?.sk && R.partTex) { tex(R.sk.boneTexture); tex(R.partTex); } for (const q of Object.values(ac.cockpit?.screens || {})) if (q?.tex) tex(q.tex); for (const t of [ac.cockpit?.pit?.pt, ac.cockpit?.pit?.lt]) if (t?.isTexture) tex(t);
    if (civil) { force = null; const cp = deckOfPage(), D = decksOf(cp), get = typeof cp?.props?.get === 'function' ? cp.props.get : D[0]?.get, tongue = tongueOf((n) => ({ v: get ? get(n) : 0, f: 1 })); r.deck = civilDeck(r, tongue); if (r.rig.skin) { const b = ac.skeleton.boneTexture; r.deck.skin = { ...r.rig.skin, t: r.id('tex', S.renderer.properties.get(b).__webglTexture), side: b.image.width }; } ac.root.traverse((o) => { r.node(o); }); }
    await window.__store(name, r, null, gl.drawingBufferWidth, gl.drawingBufferHeight);
    return JSON.stringify({ pictures: r.pics.map(([n, , c]) => `${n} ${c} draws`), textures: r.list.tex.length, world: [...r.worldTex.values()], buffers: r.list.buf.length, programs: r.list.prog.length, vaos: r.list.vao.length, nodes: r.nodes.size, cams: r.cams.map((c) => c.name), mats: r.mats.size });
  };

  // ---- the moving parts of the aircraft: every lever is moved through its range on its own, and the parts that follow it are written down ----
  const DRIVERS = { // name: [from, to, steps, how it is set]
    gear: [0, 1, 40, (s, v) => { s.gearPos = v; }], canopy: [0, 1, 16, (s, v) => { s.canopy = v; }], hook: [0, 1, 8, (s, v) => { s.hookPos = v; }], bay: [0, 1, 24, (s, v, ac) => { ac.bayPos = v; s.bay = v > 0.5; }],
    brake: [0, 1, 8, (s, v, ac, fm) => { s.sb = fm.speedbrakePos = v; }], flap: [0, 1, 8, (s, v, ac, fm) => { s.flap = fm.flap = v; }],
    elevator: [-1, 1, 8, (s, v, ac, fm) => { fm.surf.elevator = v; }], aileron: [-1, 1, 8, (s, v, ac, fm) => { fm.surf.aileron = v; }], rudder: [-1, 1, 8, (s, v, ac, fm) => { fm.surf.rudder = v; }],
    nozzle: [0, 1, 8, (s, v) => { s.nozzle = v; }], tvc: [-0.35, 0.35, 8, (s, v) => { s.fcs = { ...s.fcs, tvc: v }; }],
    burner: [0, 1, 16, (s, v) => { s.ab = v; s.abLit = v > 0; }], dry: [0, 1, 8, (s, v) => { s.n2 = 70 + 30 * v; }], lights: [0, 1, 1, (s, v) => { s.lights = v > 0.5; }], strobe: [0, 1, 1, (s, v) => { s.simTime = v > 0.5 ? 0.01 : 0.6; }], night: [0, 1, 1, (s, v) => { s.night = v > 0.5; }],
    lamp: [0, 1, 1, (s, v) => { s.landLight = v > 0.5; }], ladder: [0, 1, 1, (s, v, ac) => { ac.ladderPos = v; }], probe: [0, 1, 8, (s, v, ac) => { ac.probePos = v; }],
    bayair: [0, 1, 24, (s, v, ac) => { ac.bayPos = v; s.bay = v > 0.5; s.onGround = false; }], reverse: [0, 1, 8, (s, v, ac) => { ac.revPos = v; }], crew: [0, 1, 8, (s, v, ac) => { ac.doorPos = v; }], prop: [0, 1, 28, (s, v) => { s.n2 = 70 * v; }],
    inside: [0, 1, 1, (s, v, ac) => { ac.setInterior?.(v > 0.5); }],
  };
  // what a material or a lamp shows: values that a lever may change
  const paint = (o) => {
    if (o.isLight) return { intensity: [o.intensity] }; const m = o.material; if (!m || Array.isArray(m)) return null; const v = { opacity: [m.opacity] };
    if (m.color) v.diffuse = [m.color.r, m.color.g, m.color.b]; if (m.emissive) { const k = m.emissiveIntensity ?? 1; v.emissive = [m.emissive.r * k, m.emissive.g * k, m.emissive.b * k]; } if (m.isSpriteMaterial) v.rotation = [m.rotation];
    if (m.uniforms) for (const [n, u] of Object.entries(m.uniforms)) { const x = u?.value; if (typeof x === 'number') v[n] = [x]; else if (x?.isColor) v[n] = [x.r, x.g, x.b]; else if (x?.isVector2 || x?.isVector3 || x?.isVector4) v[n] = x.toArray(); }
    return v;
  };
  const rig = (r) => {
    const { ac, fm } = window.sim, S = window.__state; if (!S || !ac?.root) return null;
    const nodes = []; ac.root.traverse((o) => { if (o !== ac.root && o !== ac.body && !(ac.cockpit?.group && (() => { for (let q = o; q; q = q.parent) if (q === ac.cockpit.group) return true; return false; })())) nodes.push(o); });
    const inside = ac.inside; ac.inside = false; const keep = ac.root.updateMatrixWorld; ac.root.updateMatrixWorld = () => {};
    const pose = (set) => {
      const s = { ...S, gearPos: 1, canopy: 0, hookPos: 0, sb: 0, flap: 0, nozzle: 0, ab: 0, abLit: false, n2: 65, bay: false, paused: true, camDist: 1e9, fcs: { ...S.fcs, tvc: 0, alpha: 0, nzF: 1 }, lights: true, landLight: false, ladder: false, night: false, simTime: 0.6 };
      Object.assign(fm.surf, { elevator: 0, aileron: 0, rudder: 0 }); fm.speedbrakePos = fm.flap = 0; ac.bayPos = 0; if ('ladderPos' in ac) ac.ladderPos = 0; if ('probePos' in ac) ac.probePos = 0; ac.setInterior?.(false); fm.gearPos = 1; set?.(s, ac, fm); if (s.gearPos !== undefined) fm.gearPos = s.gearPos; ac.update(tiny, s); seen = nodes.map(paint);
      return nodes.map((o) => { if (o.matrixAutoUpdate) o.updateMatrix(); const p = [0, 0, 0], q = o.quaternion.clone(), k = o.scale.clone(), t = o.position.clone(); if (!o.matrixAutoUpdate) o.matrix.decompose(t, q, k); return [+o.visible, t.x, t.y, t.z, q.x, q.y, q.z, q.w, k.x, k.y, k.z]; });
    };
    let seen = null, tiny = 0; const base = pose(), colours = seen, out = []; const off = (a, b) => a.some((x, i) => Math.abs(x - b[i]) > 1e-6);
    for (const [name, [a, b, n, how]] of Object.entries(DRIVERS)) {
      if (name === 'inside' && !ac.setInterior || name === 'ladder' && !('ladderPos' in ac) || name === 'probe' && !('probePos' in ac) || name === 'bayair' && !ac.props && !ac.act?.ramp || name === 'reverse' && !('revPos' in ac) || name === 'crew' && !ac.act?.crew || name === 'prop' && !ac.props) continue;
      tiny = ac.act && /^(bay|bayair|reverse|crew)$/.test(name) ? 1e-9 : 0; // (without a step in time the C-17 takes its doors to the end at once)
      const rows = [], looks = []; for (let i = 0; i <= n; i++) { const v = a + (b - a) * i / n; rows.push(pose((s, ac, fm) => how(s, v, ac, fm))); looks.push(seen); }
      const moved = nodes.map((_, k) => k).filter((k) => rows.some((x) => off(x[k], base[k]))), tints = [];
      nodes.forEach((o, k) => { const c = colours[k]; if (c) for (const [n, v] of Object.entries(c)) { const l = looks.map((x) => x[k]?.[n] ?? v); if (l.some((x) => off(x, v))) tints.push({ id: r.node(o), name: n, rows: [v, ...l] }); } });
      if (moved.length || tints.length) out.push({ name, a, b, n: n + 1, tints, nodes: moved.map((k) => ({ id: r.node(nodes[k]), rows: [base[k], ...rows.map((x) => x[k])] })) });
    }
    tiny = 0; pose(); ac.setInterior?.(inside); ac.inside = inside; ac.root.updateMatrixWorld = keep; return { root: r.node(ac.root), body: ac.body ? r.node(ac.body) : -1, cockpit: ac.cockpit?.group ? r.node(ac.cockpit.group) : -1, out };
  };

  // ---- what else belongs to an aircraft: skinned parts with their keys, displays, lamps, points to click ----
  const extras = async (r, chunk, text) => {
    const { ac, renderer } = window.sim, pit = ac.cockpit, glTex = (t) => (t ? r.id('tex', renderer.properties.get(t).__webglTexture) : 0);
    const X = pit?.rigX; if (X?.parts) {
      const o = new Out(); o.i(glTex(X.skeleton.boneTexture), X.n, X.parts.length);
      for (const p of X.parts) { o.i(p.p); o.fl(...p.m.elements, ...p.t, ...p.q.toArray(), ...p.s.toArray(), ...(p.I || p.m).elements); o.i(p.P.length); for (const [arg, T, V] of p.P) { o.i(arg, T.length); o.fl(...T, ...V.slice(0, T.length * 3)); } o.i(p.R.length); for (const [arg, T, V] of p.R) { o.i(arg, T.length); o.fl(...T, ...V.slice(0, T.length * 4)); } }
      o.i(X.A.size); for (const [k, v] of X.A) { o.i(k); o.fl(v); } await chunk('BONE', o);
    }
    if (pit?.screens) { const o = new Out(), E = Object.entries(pit.screens).filter(([, q]) => q?.tex && q.mesh); o.i(E.length); for (const [n, q] of E) { o.i(...text(n)); o.i(glTex(q.tex), q.cv?.width || q.w, q.cv?.height || q.h, r.node(q.mesh), ...text(pit.state?.pages?.[n] || '')); } await chunk('SCRN', o); }
    const pin = window.sim.scene.userData.lightPin; if (pin) {
      const o = new Out(), L = [], count = { 0: 0, 1: 0 }; for (const p of pin.rig.children) { if (!p.isLight) continue; const k = p.isSpotLight ? 1 : 0, i = count[k]++; for (const [a, b] of pin.map) if (b === p) { let q = a; while (q && q !== ac.root) q = q.parent; if (q) L.push([k, i, a]); } }
      o.i(L.length); for (const [k, i, a] of L) { o.i(k, i, r.node(a), a.target ? r.node(a.target) : 0xffffffff); o.fl(a.color.r, a.color.g, a.color.b, a.intensity, a.distance, a.decay, a.angle || 0, a.penumbra || 0); } await chunk('LAMP', o);
    }
    if (pit?.hudOutline) { const l = [].concat(pit.hudOutline).flatMap((p) => (p.toArray ? p.toArray() : p)); await chunk('GLAS', new Float32Array(l.map(Number))); }
    if (pit?.clickables) { const o = new Out(), root = ac.cockpit.group, v = new (window.sim.THREE.Vector3)(), L = pit.clickables.filter((c) => c.obj); o.i(L.length); for (const c of L) { const b = new (window.sim.THREE.Box3)().setFromObject(c.obj), a = root.worldToLocal(b.getCenter(v)).toArray(), z = b.getSize(v).toArray(); o.fl(...a, ...z); o.i(...text(c.label || ''), ...text(c.screen || c.drag || '')); } await chunk('CLIC', o); }
  };

  // ---- aircraft on the FlightGear base (sim/f22/{fgrig,jetpit,fighter}.js): parts with their animation records, properties, switches, lamps ----
  const NORM = (p) => String(p).trim().replace(/^\/+/, '').replace(/\[0\]/g, ''), OPN = { sum: 2, difference: 3, dif: 3, product: 4, prod: 4, div: 5, mod: 6, abs: 7, neg: 8, sqr: 9, sqrt: 10, floor: 11, ceil: 12, rint: 13, round: 13, sin: 14, cos: 15, tan: 16, atan: 17, atan2: 18, deg2rad: 19, rad2deg: 20, min: 21, max: 22, and: 25, condition: 25, or: 26, not: 27, equals: 28, 'not-equals': 29, 'less-than': 30, 'greater-than': 31, 'less-than-equals': 32, 'greater-than-equals': 33 };
  const tongueOf = (value) => { // properties, words and tables of a set of records; value(name) -> { v: now, f: 1 = follows the game }
    const props = [], idx = new Map(), strings = [], tables = [], code = (s) => { let i = strings.indexOf(s); if (i < 0) i = strings.push(s) - 1; return 1e6 + i; }; // (words get a number of their own)
    const plain = (v) => (v === true ? 1 : v === false || v === undefined || v === null || v === '' || Number.isNaN(v) ? 0 : typeof v === 'string' ? (v.trim() !== '' && !isNaN(+v) ? +v : code(v)) : +v);
    const P = (n) => { n = NORM(n); let i = idx.get(n); if (i === undefined) { const p = value(n); i = props.length; idx.set(n, i); props.push([n, plain(p?.v), p?.f ? 1 : 0]); } return i; };
    const expr = (e, o) => { // a tree as a list for a machine with a stack: number of the step, its value
      const k = e.k || [], A = k.filter((x) => x.t !== 'clipMin' && x.t !== 'clipMax' && x.t !== 'entry');
      if (e.t === 'property') o.push(1, P(e.v)); else if (e.t === 'value') o.push(0, plain(e.v)); else if (e.t === 'clip') { expr(A[0] || { t: 'value', v: 0 }, o); const lo = k.find((x) => x.t === 'clipMin'), hi = k.find((x) => x.t === 'clipMax'); o.push(0, lo ? +lo.v : -1e30, 0, hi ? +hi.v : 1e30, 23, 0); }
      else if (e.t === 'table') { expr(A[0] || { t: 'value', v: 0 }, o); const t = k.filter((x) => x.t === 'entry').map((en) => [+(en.k.find((q) => q.t === 'ind')?.v ?? 0), +(en.k.find((q) => q.t === 'dep')?.v ?? 0)]).sort((x, y) => x[0] - y[0]); o.push(24, tables.push(t.flat()) - 1); }
      else if (OPN[e.t]) { for (const x of A) expr(x, o); o.push(OPN[e.t], A.length); } else if (A.length) expr(A[0], o); else o.push(0, +e.v || 0); return o;
    };
    const round = (v) => +(+v).toPrecision(8), rec = (r) => {
      const a = r.a, kind = r.t || a.t, q = { t: kind }; if (a.expr) q.v = expr(a.expr, []); else if (a.p) q.v = [1, P(a.p)]; if (a.cond) q.k = expr(a.cond, []); if (a.interp) q.i = [...a.interp].sort((x, y) => x[0] - y[0]).flat().map(Number);
      for (const [n, m] of [['f', 'f'], ['o', 'o'], ['min', 'lo'], ['max', 'hi'], ['step', 's'], ['scroll', 'w'], ['az', 'z']]) if (a[n] != null) q[m] = +a[n]; if (r.c) q.c = r.c.toArray().map(round); if (r.ax) q.a = r.ax.toArray().map(round); else if (a.a) q.a = a.a.map(Number); if (a.tc) q.x = a.tc.map(Number);
      if (kind === 'material') { q.n = r.night ? 1 : 0; q.e = a.emp && !r.night ? P(a.emp) : -1; } return q;
    };
    return { props, strings, tables, P, plain, expr, rec, round };
  };
  const fgOf = (R, extra) => {
    const { props, strings, tables, P, plain, rec, round } = tongueOf((n) => R.props.get(n));
    const parts = R.parts.map((p) => ({ b: p.back, u: p.uv ? 1 : 0, h: p.hidden ? 1 : 0, r: p.recs.map(rec) })), box = (b) => [...b.min.toArray(), ...b.max.toArray()].map(round), objs = [...R.objs.values()].map((o) => [o.key, o.part ? o.part.i : -1, box(o.box)]);
    const glTex = (t) => r_.id('tex', window.sim.renderer.properties.get(t).__webglTexture), r_ = extra.r, out = { bones: glTex(R.sk.boneTexture), side: R.sk.boneTexture.image.width, table: glTex(R.partTex), parts, objs, ...(extra.more?.({ P, box, plain }) || {}) }; return { ...out, props, strings, tables };
  };
  // what the mouse tells about a switch: a number format found by trying
  const format = (fn, pit) => { try { const at = [3, 12.3456, 0.5, 125.305, 7], out = at.map((v) => String(fn(v, pit))); for (const k of [1, 10, 100, -1]) for (const d of [0, 1, 2, 3]) for (const w of [0, 2, 3, 4, 5]) { const f = (v) => (d ? (v * k).toFixed(d) : String(Math.round(v * k))).padStart(w, '0'), s = f(at[0]), i = out[0].indexOf(s); if (i < 0) continue; const a = out[0].slice(0, i), b = out[0].slice(i + s.length); if (at.every((v, q) => out[q] === a + f(v) + b)) return { m: 3, a, b, f: k, d, w }; } } catch { /* it needs more than the number */ } return null; };
  const pitOf = (pit) => ({ P, box, plain }) => {
    const C = pit.cfg, col = (h) => { const c = new (window.sim.THREE.Color)(h); return [c.r, c.g, c.b]; }, num = (x, d) => (x === undefined || x === '' || isNaN(+x) ? d : +x), odd = [], group = pit.group.position.toArray();
    const label = (z) => {
      if (z.label) return { n: typeof z.label === 'string' ? z.label : String(z.label(pit)).split(':')[0], m: 6 }; const l = C.labels?.[z.p]; if (l) { const s = l[1]; if (Array.isArray(s)) return { n: l[0], m: 1, w: s, o: l[2] || 0 }; if (typeof s === 'function') { const f = format(s, pit); if (!f) odd.push(z.p + ' ' + String(s).slice(0, 160)); return f ? { n: l[0], ...f } : { n: l[0], m: 7 }; } return { n: l[0], m: z.kind === 'adjust' && z.n > 6 && num(z.cmds[0].b[0].max, 0) === 1 ? 2 : 0 }; }
      for (const [re, t] of C.names || []) if (re.test(z.key)) { if (typeof t !== 'function') return { n: t, m: 0 }; let s = ''; try { s = String(t(pit, z)); } catch { /* */ } odd.push(z.key + ' = ' + s); return { n: s.split(':')[0], m: 5 }; } return { n: z.obj.replace(/[-_.]+/g, ' '), m: 0 };
    };
    const zones = pit.zones.map((z) => ({ k: z.key, p: z.part ? z.part.i : -1, b: box(z.box), t: z.kind, n: z.n ?? 0, d: z.drag ? 1 : 0, v: z.p ? NORM(z.p) : '', u: z.vals?.length && !z.vals.some(isNaN) ? [...new Set(z.vals)].sort((a, b) => a - b) : undefined, c: (z.cmds || []).map((q) => q.b.map((b) => ({ c: b.cmd, p: b.p ? NORM(b.p) : '', f: num(b.f, 1), s: num(b.step, 0), hs: b.step !== undefined ? 1 : 0, lo: num(b.min, -1e30), hi: num(b.max, 1e30), w: String(b.wrap) === 'true' ? 1 : 0, l: [].concat(b.v ?? []).map(plain), x: b.script || '' }))), l: label(z) }));
    const lamps = (C.lamps || []).map((l) => { const m = l.level && /\['([^']+)'\]/.exec(String(l.level)); if (l.level && !m) odd.push('lamp ' + String(l.level)); return { p: l.p, r: l.range, c: col(l.hex ?? 0xffffff), d: l.dir || 0, w: l.dir ? l.cone || 0.01 : 0, day: l.day ?? 0, night: l.night ?? 0, v: m ? m[1] : '' }; });
    const store = Object.entries(pit.fg.s).map(([k, v]) => [NORM(k), plain(v)]), G = C.glow || {}, H = C.hud, S = Object.fromEntries(Object.entries(C.screens || {}).map(([k, s]) => [k, { w: s.px[0], h: s.px[1], hz: s.hz || 10, day: s.day ?? 1.25, night: s.night ?? 0.55 }]));
    if (odd.length) console.warn('capture: by hand: ' + odd.join(' || ').slice(0, 6000)); if (C.dimmer) console.warn('capture: dimmer ' + String(C.dimmer)); return { id: C.id, group, eye: pit.eye.toArray(), reach: pit.reach, zones, lamps, store, glow: { c: col(G.hex ?? 0xdfffe6), day: G.day ?? 0.05, night: G.night ?? 0.5 }, screens: S, cab: { sun: pit.cab?.sunShare ?? 0.35 }, hud: H ? { style: H.style || 'us', scale: H.scale || 1, fpm: H.fpm ? 1 : 0, low: H.low || 0 } : 0 };
  };
  const jetOf = (ac) => ({ P, box }) => { const C = ac.cfg, part = (re) => ac.rig.find(re).map((o) => o.part?.i ?? -1).filter((i) => i >= 0); return { id: C.id, cg: C.cg, surf: Object.fromEntries(Object.entries(ac.surf || {}).map(([k, s]) => [k, [P(s.p), s.k]])), gear: (ac.gearInfo || []).map((g) => ({ comp: P(g.comp), roll: P(g.roll), stroke: g.stroke, rpm: g.rpm })), pilot: C.pilot ? part(C.pilot) : [], stores: Object.fromEntries(Object.entries(C.stores || {}).map(([k, L]) => [k, L.map(part)])), values: Object.entries(ac.v).map(([k, v]) => [NORM(k), +v || 0]) }; };
  const flightgear = async (r, chunk, text) => {
    const { ac } = window.sim, pit = ac.cockpit;
    if (pit?.pit?.J) { const j = JSON.stringify(deckOf(pit, r)), k = JSON.stringify(turning(ac, r)); console.log(`capture: deck ${pit.pit.parts.length} parts, ${pit.hits.length} zones, ${j.length} letters; outside ${k.length}`); await chunk('FGJS', text('cockpit'), text(j)); await chunk('FGJS', text('outside'), text(k)); }
    for (const [what, R, more] of [['outside', ac.rig, ac.cfg && ac.surf ? jetOf(ac) : null], ['cockpit', pit?.rig, pit?.fg && pit.cfg ? pitOf(pit) : null]]) {
      if (!R?.parts || !R.sk || !R.partTex) continue; const j = JSON.stringify(fgOf(R, { r, more })); console.log(`capture: ${what} ${R.parts.length} parts, ${R.objs.size} objects, ${j.length} letters`); await chunk('FGJS', text(what), text(j)); }
  };

  // ---- flight decks of the transports (sim/f22/xdeck.js on sim/aircraft/a380/a380xPit.js): parts with their keys, lamps, click zones and what they do ----
  const xparts = (X, r) => {
    const R = (v) => +(+v).toPrecision(7), arr = (a) => Array.from(a, R);
    const parts = X.parts.map((p) => (p ? { n: p.n, p: p.p, e: arr(p.pre.elements), t: arr(p.T.toArray()), r: arr(p.R.toArray()), c: arr(p.C.toArray()), w: arr(p.rest.elements), b: p.box ? arr(p.box) : [], k: [...p.ch].map(([a, L]) => ({ a, l: L.map((c) => ({ k: c.k, t: arr(c.t), v: arr(c.v) })) })), x: p.pose ? Object.entries(p.pose).map(([a, k]) => [a, R(k)]) : [] } : { n: '' }));
    const mats = X.meshes.map((m) => { const q = m.material, e = q.emissive; return { i: r.node(m), m: q.userData.src || '', l: q.userData.leg ? 1 : 0, v: q.userData.mv ? 1 : 0, e: e ? arr([e.r, e.g, e.b]) : [], x: q.emissiveMap ? 1 : 0, g: q.userData.role === 'glass' ? 1 : 0 }; });
    const lamps = (X.lampList || []).map((l) => ({ k: l.k || '', p: arr(l.p.toArray()), w: R(l.w), c: arr(l.hex.toArray()), d: l.d ? arr(l.d.toArray()) : [], n: R(l.cone) }));
    return { parts, mats, lamps };
  };
  const deckOf = (pit, r) => {
    const X = pit.pit, J = X.J, glTex = (t) => r.id('tex', window.sim.renderer.properties.get(t).__webglTexture), R = (v) => +(+v).toPrecision(7), arr = (a) => Array.from(a, R), P = pit.pages;
    const { parts, mats, lamps } = xparts(X, r);
    // what a control does: it is worked once in both directions while every call and every change is written down
    const GROUPS = [['', pit.sw], ['kn.', pit.kn], ['fl.', pit.fl], ['scr.', pit.scr], ['knobLt.', pit.knobLt]].filter(([, o]) => o), flat = () => { const m = new Map(); for (const [n, o] of GROUPS) for (const k in o) if (typeof o[k] !== 'object') m.set(n + k, +o[k]); return m; };
    const keep = GROUPS.map(([, o]) => ({ ...o })), pages = { ...pit.state.pages }, simple = P && Object.fromEntries(Object.entries(P).filter(([, v]) => typeof v !== 'object' && typeof v !== 'function')), lists = P && Object.entries(P).filter(([, v]) => Array.isArray(v) && v.length < 20 && v.every((x) => typeof x !== 'object')).map(([k, v]) => [k, [...v]]);
    const back = () => { GROUPS.forEach(([, o], i) => { for (const k in o) if (!(k in keep[i])) delete o[k]; Object.assign(o, keep[i]); }); Object.assign(pit.state.pages, pages); if (P) { Object.assign(P, simple); for (const [k, v] of lists) P[k].splice(0, 99, ...v); } }, ctl = pit.ctl, tg = pit._tg, pr = pit._pr, extra = ['test', 'fireTest', 'rel', 'ack', 'altStep', 'trimT', 'trimD', 'redraw', 'annlt'].map((k) => [k, pit[k]]);
    const probe = (f, zero) => {
      const calls = []; pit.ctl = new Proxy({}, { get: (t, k) => (...a) => { calls.push([k, ...a.map((x) => (typeof x === 'number' ? R(x) : x))]); } }); pit._tg = new Map(); pit._pr = new Map(); if (zero) zero(); const a = flat(); let bad = ''; try { f(); } catch (e) { bad = String(e.message || e); }
      const b = flat(), out = { c: calls, s: [...b].filter(([k, v]) => v !== (a.get(k) ?? 0)).map(([k, v]) => [k, R(a.get(k) ?? 0), R(v)]), t: [...pit._tg].map(([k, v]) => [k, R(v.to), v.v]), p: [...pit._pr.keys()] }; if (bad) out.bad = bad; pit.ctl = ctl; pit._tg = tg; pit._pr = pr; return out;
    };
    const say = (c) => { try { return typeof c.label === 'function' ? String(c.label()) : c.label || ''; } catch { return ''; } }, zones = [];
    for (const h of pit.hits) {
      const c = h.userData.ctl, f = h.userData.f, first = h.userData.first, z = { n: typeof h.userData.name === 'string' ? h.userData.name : '', l: say(c), k: c.screen ? 'screen' : c.drag ? 'drag' : c.turn ? 'turn' : c.step ? 'step' : 'act', a: c.axis ? 1 : 0, x: c.px || 0 }; zones.push(z);
      if (c.screen) { const g = h.geometry; z.n = c.screen; z.q = { p: arr(g.attributes.position.array), u: arr(g.attributes.uv.array), i: Array.from(g.index.array), f: pit._fol.find((q) => q.o === h)?.p.i ?? -1 }; continue; }
      z.m = arr([...h.position.toArray(), ...h.quaternion.toArray(), ...h.scale.toArray()]); z.f = typeof first === 'number' ? first : first === true ? 0.45 : 0; z.g = typeof first === 'function' ? 1 : 0; if (f) { z.o = f.p.i; z.c = arr(f.c.toArray()); z.s = arr(f.s.toArray()); } else z.o = -1;
      const clear = () => { if (z.n && z.n in pit.sw) pit.sw[z.n] = 0; };
      if (c.drag) z.d = probe(() => c.drag(0, -10)); else if (c.turn || c.step) { const t = c.turn || c.step; z.d = probe(() => t(1, false)); back(); z.e = probe(() => t(-1, false)); back(); z.h = probe(() => t(1, true)); back(); if (c.turn && z.n in pit.sw) { clear(); z.w = probe(() => t(1, false)); back(); } if (c.act) { z.i = probe(() => c.act()); back(); } }
      else { z.d = probe(() => c.act?.(), clear); z.y = say(c); z.e = probe(() => c.act?.()); z.z = say(c); } back();
    }
    for (const [k, v] of extra) pit[k] = v;
    const jobs = pit.jobs.map((j) => ({ n: j.name, i: r.node(j.mesh), t: glTex(j.tex), w: j.W || j.w, h: j.H || j.h, b: j.b ? arr(j.b) : [], x0: j.x0 ?? 0, y0: j.y0 ?? 0, f: j.info || '', c: arr(j.mat.color.toArray()) }));
    return { deck: 1, id: pit.group.name, off: pit.off, eye: arr(pit.fgEye), reach: pit.reach, place: [r.node(X.group), r.node(pit.group)], parts, table: glTex(X.pt), lamptable: glTex(X.lt), high: X.lt.image.height, legends: J.legends.map((l) => [l.n || '', l.k || '']), start: arr(X.ld), zones, mats, jobs, lamps,
      follow: pit._fol.map((f) => [r.node(f.o), f.p.i]), go: [...tg].map(([a, t]) => [a, R(t.to)]), amp: [...pit._amp], values: [...flat()].map(([k, v]) => [k, R(v)]), arms: [pit.hudArm, pit.hudArm2].filter(Boolean).map((o) => r.node(o)), cab: pit.cab ? pit.cab.sunShare ?? 0.35 : -1 };
  };
  // what turns or springs outside: propellers, fans, wheels, legs
  const turning = (ac, r) => {
    const q = (o) => [...o.position.toArray(), ...o.quaternion.toArray()].map((v) => +v.toPrecision(7)), out = {}; if (ac.props) out.props = ac.props.map((p) => ({ i: r.node(p.spin), d: p.dir, q: q(p.spin) })); if (ac.fans) out.fans = ac.fans.map((f) => ({ i: r.node(f.piv), d: f.dir, k: f.k, q: q(f.piv) }));
    if (ac.wheels) out.wheels = ac.wheels.map((w) => ({ i: r.node(w.mesh), n: w.nose ? 1 : 0, a: w.axis?.toArray() || [1, 0, 0], q: w.q0?.toArray() || [0, 0, 0, 1], p: w.mesh.position.toArray() }));
    if (ac.gear && !ac.wheels) out.gear = ac.gear.map((g) => ({ k: g.kind, i: g.idx, slide: r.node(g.slide), steer: g.steer ? r.node(g.steer) : -1, w: g.wheels.map((w) => r.node(w)), q: q(g.slide) })); return out;
  };

  // ---- civil aircraft (flight.html, sim/aircraft/**): every outside by levers, the decks made of FlightGear parts by their records ----
  const isCivil = () => !!window.sim && 'assist' in window.sim, deckOfPage = () => window.sim.mc || window.sim.ac.cockpit || null, groupOf = (cp) => cp?.group || cp?.root || null;
  // every object of the deck that holds moving parts of FlightGear (its own class or an imported set of instruments)
  const decksOf = (cp) => {
    const out = [], seen = new Set(); let edge = [cp];
    for (let d = 0; d < 4; d++) { const next = []; for (const o of edge) { if (!o || typeof o !== 'object' || seen.has(o) || o.isObject3D || o.isMaterial || o.isTexture || ArrayBuffer.isView(o)) continue; seen.add(o); if (o === window.sim.ac && d || o === window.sim.sys || o === window.sim.fm || o === window.sim.world) continue; if (Array.isArray(o.live) && o.live[0]?.recs && o.live[0].chain) out.push(o); if (!Array.isArray(o)) for (const k of Object.keys(o)) next.push(o[k]); } edge = next; }
    return out;
  };
  // parts that are only sometimes there must be drawn in the recorded pictures
  const showAll = (root, extra) => { root.traverse((o) => { if (o.isBatchedMesh) { o.sortObjects = false; o.perObjectFrustumCulled = false; for (let i = 0; i < o._instanceInfo.length; i++) if (o._instanceInfo[i].active) o.setVisibleAt(i, true); } }); for (const o of extra) o.visible = true; };
  const civilRig = (r) => {
    const { ac, fm, sys, world, renderer } = window.sim, S = window.__state, TAU = Math.PI * 2; if (!S || !ac?.root) return null;
    const cp = deckOfPage(), pit = groupOf(cp), T3 = window.sim.THREE, inPit = (o) => { for (let q = o; q; q = q.parent) if (q === pit) return true; return false; }, nodes = []; ac.root.traverse((o) => { if (o !== ac.root && !inPit(o)) nodes.push(o); });
    // middle of what each bone moves: a turning wheel must stay on its axle between two steps
    const mid = new Map(), bones = ac.skeleton?.bones || [], skins = nodes.filter((o) => o.isSkinnedMesh); if (bones.length) {
      const box = bones.map(() => [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]); for (const m of skins) { const p = m.geometry.attributes.position, s = m.geometry.attributes.skinIndex; for (let i = 0; i < p.count; i++) { const b = box[s.getX(i)]; if (b) for (let k = 0; k < 3; k++) { const v = p.getComponent(i, k); if (v < b[k]) b[k] = v; if (v > b[k + 3]) b[k + 3] = v; } } }
      box.forEach((b, i) => { if (b[0] < 1e8) mid.set(bones[i], [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2]); });
    }
    // values of the flight model are set over it and given back afterwards
    const kept = [], put = (o, k, v) => { if (!o) return; if (!kept.some((q) => q[0] === o && q[1] === k)) kept.push([o, k, Object.getOwnPropertyDescriptor(o, k)]); try { o[k] = v; } catch { /* read only */ } if (o[k] !== v) Object.defineProperty(o, k, { value: v, writable: true, configurable: true, enumerable: true }); };
    const back = () => { for (const [o, k, d] of kept.reverse()) { delete o[k]; if (d) Object.defineProperty(o, k, d); } }, E = sys.eng || [], many = (k, v) => { if (Array.isArray(ac[k])) put(ac, k, ac[k].map(() => v)); else if (k in ac || k === '_le') put(ac, k, v); }, degrees = !!ac.objs, has = (k) => k in ac;
    const start = (s) => { // on the ground, everything in, engines still
      Object.assign(s, { ias: 100, alpha: 0, mach: 0.2, n1: [0, 0], n2: [0, 0], np: 0, rpm: 0, rpmEach: [0, 0], reverserPos: [0, 0], reverse: 0, powered: true, volts: 28 });
      put(fm, 'surf', { elevator: 0, aileron: 0, rudder: 0 }); put(fm, 'flap', 0); put(fm, 'speedbrakePos', 0); put(fm, 'gearPos', 1); put(fm, '_steer', 0); put(fm, 'onGround', true); put(fm, 'wow', true); put(fm, 'crashed', false); put(fm, 'rpm', 0); put(fm, 'propRpm', [0, 0]); put(fm, 'reheat', [0, 0]); put(fm, 'vel', [0, 0, 0]); put(fm, 'alpha', 0);
      for (const [k, v] of [['flaps', 0], ['trim', 0], ['speedbrake', 0], ['parkingBrake', false]]) put(fm.controls, k, v); for (const g of fm.gearState) { put(g, 'contact', true); put(g, 'compression', 0); put(g, 'omega', 0); }
      for (const [k, v] of [['doorCmd', 0], ['canopyCmd', 0], ['cargoDoor', false], ['doorsOpen', false], ['tipCmd', 1], ['doorWanted', null]]) if (has(k)) put(ac, k, v); if (sys.cowlPos) put(sys, 'cowlPos', [0, 0]); for (const e of E) if (e && 'feather' in e) put(e, 'feather', 0); if (world.sky) put(world.sky, 'night', 0);
    };
    const hold = () => { for (const [k, v] of [['tilt', 0], ['_lvl', 1], ['gearDoor', 0], ['door', 0], ['doorPos', 0], ['canopy', 0], ['tip', 1], ['sb', 0], ['rev', 0], ['landPos', 0], ['apuFlap', 0], ['slat', 0], ['_le', 0], ['fanAng', 0], ['wheelAng', 0], ['propAng', 0], ['_n1', 0]]) if (has(k)) many(k, v); if (ac.ext) { put(ac.ext, 'landExt', [0, 0]); put(ac.ext, 'doorK', 0); } spin(0, 0); spin(1, 0); if (Array.isArray(ac.wheels)) for (const w of ac.wheels) if ('ang' in w) w.ang = 0; };
    const spin = (side, a) => { for (const o of ac.objs || []) { if (o.wheel >= 0 || !o.st) continue; const c = mid.get(o.bone); if ((c && c[0] > 0 ? 1 : 0) !== side) continue; o.recs.forEach((q, i) => { if ((q.a?.t || q.t) === 'spin') o.st.spin[i] = a * 360; }); } for (const f of ac.fans || []) if ((f.engine ?? 0) === side) f.angle = a * TAU; if (!side && typeof ac.fanAng === 'number') ac.fanAng = a * TAU; };
    const wheel = (i, a) => { if (ac.wheelAng) { const l = [0, 0, 0]; l[i] = degrees ? a * 360 : a * TAU; put(ac, 'wheelAng', l); } if (Array.isArray(ac.wheels)) for (const w of ac.wheels) if (w.gear === i) w.ang = a * TAU; };
    const prop = (i, a) => { if (Array.isArray(ac.propAng)) { const l = ac.propAng.map(() => 0); l[i] = a * 360; put(ac, 'propAng', l); } else if (!i && typeof ac.propAng === 'number') put(ac, 'propAng', degrees ? a * 360 : a * TAU); }, turns = (s, a, b) => { s.rpm = s.np = a; s.rpmEach = [a, b]; put(fm, 'rpm', a); put(fm, 'propRpm', [a, b]); };
    const air = () => { put(fm, 'onGround', false); put(fm, 'wow', false); for (const g of fm.gearState) put(g, 'contact', false); }, SEEN = [(s) => turns(s, 600, 600), (s) => { turns(s, 2400, 2400); s.n1 = [100, 100]; }, (s) => { s.n1 = [40, 40]; }], twin = Array.isArray(ac.propAng), props = has('propAng');
    // name: from, to, steps, what is set (the parts jump to their goals), what is put right after that, surroundings, 1 = only turns (never shows or hides anything)
    const L = {
      gear: [0, 1, 40, (s, v) => put(fm, 'gearPos', v)], gate: has('gearDoor') && [0, 1, 12, null, (v) => many('gearDoor', v)], tilt: (has('tilt') || has('_lvl')) && [0, 1, 10, null, (v) => { many('tilt', v); many('_lvl', 1 - v); }],
      steer: [-1.3, 1.3, 26, (s, v) => put(fm, '_steer', v)], comp0: [0, 0.6, 24, (s, v) => put(fm.gearState[0], 'compression', v)], comp1: [0, 0.6, 24, (s, v) => put(fm.gearState[1], 'compression', v)], comp2: [0, 0.6, 24, (s, v) => put(fm.gearState[2], 'compression', v)],
      wheel0: [0, 1, 24, null, (v) => wheel(0, v), null, 1], wheel1: [0, 1, 24, null, (v) => wheel(1, v), null, 1], wheel2: [0, 1, 24, null, (v) => wheel(2, v), null, 1],
      elevator: [-1, 1, 16, (s, v) => { fm.surf.elevator = v; }, () => many('sb', 0)], aileron: [-1, 1, 16, (s, v) => { fm.surf.aileron = v; }, () => many('sb', 0)], roll: has('sb') && [-1, 1, 20, (s, v) => { fm.surf.aileron = v; }, () => { fm.surf.aileron = 0; many2(); }], rudder: [-1, 1, 16, (s, v) => { fm.surf.rudder = v; }],
      aileronfast: [-1, 1, 16, (s, v) => { fm.surf.aileron = v; }, () => many('sb', 0), (s) => { s.ias = 300; }], rudderfast: [-1, 1, 16, (s, v) => { fm.surf.rudder = v; }, null, (s) => { s.ias = 300; }], trim: [-1, 1, 8, (s, v) => put(fm.controls, 'trim', v)],
      flap: [0, 1, 40, (s, v) => { put(fm, 'flap', v); put(fm.controls, 'flaps', v); }, /b737/.test(window.sim.aircraft) ? (v) => many('slat', v) : null], slat: (has('slat') || has('_le')) && !/b737/.test(window.sim.aircraft) && [0, 1, 20, null, (v) => { many('slat', v); many('_le', v); }],
      brake: [0, 1, 10, (s, v) => { put(fm, 'speedbrakePos', v); put(fm.controls, 'speedbrake', v); }, (v) => { if (has('sb')) many2('sb'); }], brakeair: [0, 1, 10, (s, v) => { put(fm, 'speedbrakePos', v); put(fm.controls, 'speedbrake', v); }, (v) => { if (has('sb')) many2('sb'); }, air],
      reverse: [0, 1, 10, (s, v) => { s.reverserPos = [v, v]; s.reverse = v; }, (v) => many('rev', v)], burner: ac.plumes && [0, 1, 10, (s, v) => put(fm, 'reheat', [v, v])], ramp: ac.ext && [0.2, 2.1, 19, (s, v) => { s.mach = v; }],
      fan0: [0, 1, 24, null, (v) => spin(0, v), null, 1], fan1: [0, 1, 24, null, (v) => spin(1, v), null, 1], n1: [0, 110, 55, (s, v) => { s.n1 = [v, v]; s.n2 = [v, v]; }, () => { spin(0, 0); spin(1, 0); if (typeof ac.fanAng === 'number') ac.fanAng = 0; }],
      prop0: props && [0, 1, 36, null, (v) => prop(0, v), null, 1], prop1: twin && [0, 1, 36, null, (v) => prop(1, v), null, 1], rpm0: props && [0, 2800, 56, (s, v) => turns(s, v, 0)], rpm1: twin && [0, 2800, 56, (s, v) => turns(s, 0, v)], rpmin: props && !twin && [0, 2800, 56, (s, v) => turns(s, v, 0), null, () => ac.setInterior(true)],
      feather0: E[0] && 'feather' in E[0] && [0, 1, 8, (s, v) => put(E[0], 'feather', v)], feather1: E[1] && 'feather' in E[1] && [0, 1, 8, (s, v) => put(E[1], 'feather', v)], cowl: sys.cowlPos && [0, 1, 8, (s, v) => put(sys, 'cowlPos', [v, v])],
      door: [0, 1, 24, (s, v) => { for (const k of ['doorCmd', 'canopyCmd']) if (has(k)) put(ac, k, 0); }, (v) => { for (const k of ['door', 'doorPos', 'canopy']) many(k, v); if (ac.ext) put(ac.ext, 'doorK', v); }], tip: /b779/.test(window.sim.aircraft) && [0, 1, 20, null, (v) => many('tip', v)],
      landarm: (has('landPos') || ac.ext) && [0, 1, 10, null, (v) => { many('landPos', v); if (ac.ext) put(ac.ext, 'landExt', [v, v]); }], apu: has('apuFlap') && [0, 1, 6, null, (v) => many('apuFlap', v)], vane: [-10, 25, 7, (s, v) => { s.alpha = v; }, null, () => put(fm, 'vel', [0, 0, -60])],
      night: [0, 1, 1, (s, v) => { if (world.sky) put(world.sky, 'night', v); }], inside: [0, 1, 1, () => {}, (v) => ac.setInterior(v > 0.5)],
    };
    let sbNow = null; const many2 = () => { if (sbNow) put(ac, 'sb', sbNow); };
    const keepU = ac.root.updateMatrixWorld, cu = cp?.update, inside = ac.inside; ac.root.updateMatrixWorld = () => {}; if (cp) cp.update = () => {};
    const STD = new Set(['diffuse', 'opacity', 'emissive', 'roughness', 'metalness', 'rotation']), own = (o) => { // also the values of our own additions to the materials
      const v = paint(o); if (!v || o.isLight || !o.material || Array.isArray(o.material) || o.material.uniforms) return v; const U = renderer.properties.get(o.material).uniforms; if (U) for (const [n, u] of Object.entries(U)) { if (STD.has(n) || n in v) continue; const x = u?.value; if (typeof x === 'number') v[n] = [x]; else if (x?.isColor) v[n] = [x.r, x.g, x.b]; else if (x?.isVector2 || x?.isVector3 || x?.isVector4) v[n] = x.toArray(); } return v;
    };
    const p = new T3.Vector3(), q = new T3.Quaternion(), k = new T3.Vector3(), c = new T3.Vector3();
    const pose = (def, v, extra) => {
      const s = { ...S }; ac.setInterior?.(false); start(s); def?.[5]?.(s); extra?.(s); def?.[3]?.(s, v); ac.update(0, s); ac.update(0, s); sbNow = has('sb') ? [...ac.sb] : null; hold(); def?.[4]?.(v); ac.update(1e-9, s); ac.update(1e-9, s);
      const rows = nodes.map((o) => { if (o.matrixAutoUpdate) o.updateMatrix(); const e = o.matrix.elements; if (Math.abs(e[0]) + Math.abs(e[1]) + Math.abs(e[2]) < 1e-7) return [0]; if (o.matrixAutoUpdate) { p.copy(o.position); q.copy(o.quaternion); k.copy(o.scale); } else o.matrix.decompose(p, q, k); const m = mid.get(o); if (m) p.copy(c.set(...m)).applyMatrix4(o.matrix); return [+o.visible, p.x, p.y, p.z, q.x, q.y, q.z, q.w, k.x, k.y, k.z]; });
      return { rows, looks: nodes.map(own) };
    };
    const off = (a, b, e = 1e-6) => a.some((x, i) => Math.abs(x - b[i]) > e), fill = (row, k, list) => { if (row[k].length > 1) return; const w = list.find((l) => l[k].length > 1); if (w) row[k] = [0, ...w[k].slice(1)]; };
    const base = pose(null), more = SEEN.map((e) => pose(null, 0, e).rows), rest = base.rows.map((x) => [...x]); nodes.forEach((_, i) => fill(rest, i, more)); const out = [], shy = new Set(), odd = [];
    for (const [name, d] of Object.entries(L)) {
      if (!d) continue; const [a, b, n] = d, envs = d[6] ? [null, ...SEEN] : [null], zero = name === 'vane' ? 0 : Math.max(a, Math.min(b, 0)), envRest = pose(d, name === 'gear' || name === 'tip' ? 1 : zero), all = [];
      for (let i = 0; i <= n; i++) { const v = a + (b - a) * i / n, sets = envs.map((e) => pose(d, v, e)); all.push({ rows: nodes.map((_, j) => sets.map((x) => x.rows[j]).find((x) => x.length > 1) || [0]), looks: sets[0].looks }); }
      const rows = all.map((x) => x.rows); nodes.forEach((_, j) => { for (let i = 0; i <= n; i++) if (rows[i][j].length === 1) { let w = null; for (let t = 1; t <= n && !w; t++) for (const y of [i - t, i + t]) if (rows[y]?.[j].length > 1) { w = rows[y][j]; break; } rows[i][j] = [0, ...(w || (rest[j].length > 1 ? rest[j] : [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1])).slice(1)]; } });
      const moved = []; nodes.forEach((o, j) => { // shown or hidden: only where the lever changes it against its own surroundings
        const r0 = rest[j], e0 = envRest.rows[j], on = r0[0]; for (const x of rows) { x[j] = [...x[j]]; x[j][0] = d[6] || x[j][0] === e0[0] ? on : x[j][0]; } if (r0.length > 1 && e0.length > 1 && off(r0.slice(1), e0.slice(1), 1e-4)) odd.push(name + ':' + (o.name || o.type)); if (rows.some((x) => off(x[j], r0.length > 1 ? r0 : [on, ...x[j].slice(1)]))) moved.push(j); if (rows.some((x) => x[j][0] !== on)) shy.add(o); });
      const tints = []; nodes.forEach((o, j) => { const c0 = base.looks[j], e0 = envRest.looks[j]; if (c0 && e0) for (const [n, v] of Object.entries(c0)) { const l = all.map((x) => (x.looks[j]?.[n] ?? v).map((y, i) => v[i] + y - (e0[n] ?? v)[i])); if (l.some((x) => off(x, v))) tints.push({ id: r.node(o), name: n, rows: [v, ...l] }); } });
      if (moved.length || tints.length) out.push({ name, a, b, n: n + 1, tints, nodes: moved.map((j) => ({ id: r.node(nodes[j]), rows: [rest[j].length > 1 ? rest[j] : [rest[j][0], ...rows[0][j].slice(1)], ...rows.map((x) => x[j])] })) });
    }
    for (const o of nodes) if (o.isSprite) shy.add(o); pose(null); back(); ac.setInterior?.(inside); ac.root.updateMatrixWorld = keepU; if (cp) cp.update = cu; if (odd.length) console.warn('capture: other place at rest: ' + [...new Set(odd)].slice(0, 30).join(' '));
    // skin: where the shaders find the bones; checks that a bone's own matrix is all they need
    let skin = null; if (bones.length) { const id = ac.skeleton.boneInverses[0].clone().multiply(skins[0].bindMatrix), bad = skins.some((m) => ac.skeleton.boneInverses.some((b, i) => bones[i] && off(new T3.Matrix4().multiplyMatrices(b, m.bindMatrix).elements, new T3.Matrix4().elements, 1e-4))); if (bad) console.warn('capture: bones do not start at rest ' + id.elements.map((x) => x.toFixed(3))); skin = { bones: bones.map((b) => r.node(b)), meshes: skins.map((m) => r.node(m)) }; }
    return { root: r.node(ac.root), body: -1, cockpit: pit ? r.node(pit) : -1, out, shy: [...shy], centres: [...mid].map(([o, m]) => [r.node(o), ...m]), skin };
  };
  // lamps that light the scene, in the order three.js numbers them
  const lampsNow = (r) => {
    const { scene, ac } = window.sim, L = [], mine = (o) => { for (let q = o; q; q = q.parent) if (q === ac.root) return true; return false; }, walk = (o) => { if (!o.visible) return; if (o.isLight) L.push(o); for (const k of o.children) walk(k); }; walk(scene);
    L.sort((a, b) => (b.castShadow ? 2 : 0) - (a.castShadow ? 2 : 0) + (b.map ? 1 : 0) - (a.map ? 1 : 0)); const n = {}, out = []; for (const l of L) { const t = l.isSpotLight ? 1 : l.isPointLight ? 0 : 2, i = n[t] ?? 0; n[t] = i + 1; if (t < 2 && mine(l)) out.push([t, i, l]); } return out;
  };
  // the deck: parts with their records, batches, boxes, what can be clicked, displays, its light by day and night
  const civilDeck = (r, tongue) => {
    const { ac, renderer, sys, world, THREE: T3 } = window.sim, cp = deckOfPage(), group = groupOf(cp); if (!cp) return null; const glTex = (t) => (t ? r.id('tex', renderer.properties.get(t).__webglTexture) : 0), R = (v) => +(+v).toPrecision(7), arr = (a) => Array.from(a, R), { P, expr, rec, plain, props, strings, tables } = tongue, decks = decksOf(cp);
    const parts = [], boxes = [], picks = [], named = new Map(), text = (l) => { try { return typeof l === 'function' ? String(l() ?? '') : String(l ?? ''); } catch { return ''; } };
    // the lamp behind a lens (ConcordeCockpit._lampOf): its condition is mended the same way
    const lampCond = (L) => { const ud = L.nodes?.[0]?.userData || {}, a = (ud.fg || []).find((x) => x.t === 'material' && x.em && x.cond && L.lamp.key === JSON.stringify(x.cond) + x.em.join(',')); if (!a) { console.warn('capture: lamp without condition ' + ud.inst + ' ' + ud.obj); return null; } const gear = !/^Autopilot$/.test(ud.inst || ''), fix = (t) => (!t || typeof t !== 'object' ? t : !t.k?.length && (t.t === 'not' || t.t === 'or') ? (gear ? { t: t.t === 'or' ? 'and' : 'or', k: [] } : t.t === 'not' ? { t: 'and', k: [] } : t) : { ...t, k: t.k?.map(fix) }); return expr(fix(a.cond), []); };
    decks.forEach((D, d) => D.live.forEach((L) => {
      const ud = L.node?.userData || L.nodes?.[0]?.userData || {}, inst = L.inst && !Array.isArray(L.inst) ? L.inst : ud.inst, at = Array.isArray(L.inst) ? L.inst : L.bi || [], q = { n: `${inst ?? ''}|${L.obj ?? ud.obj ?? ''}`, r: L.recs.map(rec) }; if (d) q.d = d;
      if (at.length) q.i = at.map(({ bm, id, lamp }) => [glTex(bm._matricesTexture), id, lamp ? 1 : 0]); else { const g = L.chain.length ? L.chain.map((c) => r.node(c.g)).reverse() : [r.node(L.root)], m = []; L.root.traverse((o) => { if (o.isMesh) m.push(r.node(o)); }); q.g = g; q.m = m; q.u = L.tex ? 1 : 0; } if (L.lamp) q.k = lampCond(L);
      for (const n of L.nodes || (L.node ? [L.node] : [])) named.set(n, parts.length); parts.push(q);
    }));
    const box6 = (b) => arr([...b.min.toArray(), ...b.max.toArray()]), acts = (l) => (l || []).map((a) => ({ n: a.btn ?? 0, m: a.name || '', ...(a.cond ? { k: expr(a.cond, []) } : {}), b: (a.b || []).map((b) => ({ c: b.cmd || '', p: b.p ? NORM(b.p) : '', ...(b.p2 ? { q: [].concat(b.p2).map(NORM) } : {}), ...(b.v !== undefined ? { v: String(b.v) } : {}), ...(b.vs ? { l: b.vs.map(String) } : {}), ...(b.step !== undefined || b.f !== undefined ? { s: +(b.step ?? b.f) || 0 } : {}), ...(b.min != null ? { lo: +b.min } : {}), ...(b.max != null ? { hi: +b.max } : {}), ...(b.wrap !== undefined ? { w: String(b.wrap) === 'true' ? 1 : 2 } : {}), ...(b.script ? { x: b.script } : {}), ...(b.cond ? { k: expr(b.cond, []) } : {}) })) }));
    const B = cp.fgBoxes instanceof Map ? cp.fgBoxes : null, seenPick = new Set(), addPick = (inst, obj, fg) => { for (const a of fg || []) if (a.t === 'pick' || a.t === 'knob' || a.t === 'slider') { const j = [String(inst ?? ''), String(obj ?? ''), a.t[0], acts(a.act)], s = JSON.stringify(j); if (!seenPick.has(s)) { seenPick.add(s); picks.push(j); } } };
    if (B) for (const [n, b] of B) { const ud = n.userData || {}; boxes.push([String(ud.inst ?? ''), String(ud.obj ?? ''), b.isEmpty() ? [] : box6(b), named.get(n) ?? -1]); addPick(ud.inst, ud.obj, ud.fg); }
    decks.forEach((D, d) => { for (const b of D.boxes || []) boxes.push([String(b.inst ?? ''), String(b.obj ?? ''), box6(b.b), -1, d]); for (const p of D.picks || []) if (p.a) addPick(p.inst, p.obj, [p.a]); });
    const hits = (cp.hits || []).map((h) => { const c = h.userData?.ctl || {}, g = h.geometry?.type || ''; h.updateMatrixWorld?.(); return { l: text(c.label), g: [].concat(text(c.guide) || []).join(' '), c: text(c.cursor), n: text(h.userData?.name), m: arr([...h.position.toArray(), ...h.quaternion.toArray(), ...h.scale.toArray()]), ...(/Cylinder/.test(g) ? { r: 1 } : {}), ...(c.wheel ? { w: 1 } : {}), ...(c.drag ? { d: 1 } : {}), ...(h.parent && h.parent !== group ? { p: r.node(h.parent) } : {}) }; });
    // displays and other pictures drawn at run time: where they are kept in the program, and the parts that show them
    const path = new Map(), seen = new Set(), objs = [], own = new Map(), mine = (o) => { for (let q = o; q; q = q.parent) if (q === ac.root) return true; return false; }; let edge = [['', cp], ['ac', ac]]; for (let d = 0; d < 7 && edge.length; d++) { const next = []; for (const [n, o] of edge) { if (!o || typeof o !== 'object' || seen.has(o)) continue; seen.add(o); if (o.isTexture) { if (!path.has(o)) path.set(o, n); if (o.image && typeof o.image === 'object' && !path.has(o.image)) path.set(o.image, n); continue; } if (typeof HTMLCanvasElement !== 'undefined' && o instanceof HTMLCanvasElement) { if (!path.has(o)) path.set(o, n); continue; } if (o.isObject3D && n && !/^(hits|highlight|guideBox|ac|root|model)\b/.test(n) && objs.length < 600 && mine(o)) objs.push([n, r.node(o)]); if (o.isMaterial && n && !/^(ac|look|cab)\b/.test(n) && own.size < 400 && !own.has(o)) own.set(o, [n, [], arr(o.emissive ? o.emissive.toArray() : [0, 0, 0]), arr(o.color ? o.color.toArray() : [1, 1, 1])]); if (o === sys || o === window.sim.fm || o === world || o === renderer || o.isObject3D || o.isBufferGeometry || ArrayBuffer.isView(o) || o instanceof Element) continue; if (o instanceof Map) { for (const [k, v] of o) if (typeof k === 'string') next.push([`${n}.${k}`, v]); continue; } for (const k of Object.keys(o)) { let v; try { v = o[k]; } catch { continue; } if (v && typeof v === 'object') next.push([n ? `${n}.${k}` : k, v]); } } edge = next; }
    ac.root.traverse((o) => { for (const m of [].concat(o.material || [])) if (own.has(m)) own.get(m)[1].push(r.node(o)); });
    const sheets = new Map(); ac.root.traverse((o) => { for (const m of [].concat(o.material || [])) for (const k of ['map', 'emissiveMap', 'alphaMap']) { const t = m[k]; if (!t?.image || !(t.isCanvasTexture || t.image instanceof HTMLCanvasElement)) continue; let q = sheets.get(t); if (!q) sheets.set(t, (q = { n: path.get(t) || path.get(t.image) || o.name || '', t: glTex(t), w: t.image.width, h: t.image.height, y: t.flipY ? 1 : 0, i: [], k })); if (!q.i.includes(r.node(o))) q.i.push(r.node(o)); } });
    // its light: day and night, the knob of the panel light, with and without electricity
    const inPit = [], lights = []; ac.root.traverse((o) => { let q = o; while (q && q !== group) q = q.parent; if (q || o.isLight) inPit.push(o); }); const S = window.__state, was = [world.sky?.night, cp._nightK, sys.state?.lights?.panel, ac.inside], states = [[0, 0, 1], [0, 1, 1], [1, 0, 1], [1, 0.5, 1], [1, 1, 1], [0, 0, 0], [1, 1, 0]], STD = new Set(['roughness', 'metalness', 'rotation']);
    const look = (o) => { const v = paint(o); if (!v || o.isLight || !o.material || Array.isArray(o.material)) return v; const U = renderer.properties.get(o.material).uniforms; if (U && !o.material.uniforms) for (const [n, u] of Object.entries(U)) { if (STD.has(n) || n in v) continue; const x = u?.value; if (typeof x === 'number') v[n] = [x]; else if (x?.isColor) v[n] = [x.r, x.g, x.b]; else if (x?.isVector2 || x?.isVector3 || x?.isVector4) v[n] = x.toArray(); } if (o.material.envMapIntensity !== undefined) v.envMapIntensity = [o.material.envMapIntensity]; return v; };
    const update = (s) => { ac.inside = true; ac.update(1e-6, s); if (window.sim.mc) window.sim.mc.update?.(1e-6, s, true); }, shots = states.map(([night, panel, on]) => { if (world.sky) world.sky.night = night; if (sys.state?.lights) sys.state.lights.panel = panel; for (const x of [cp, cp.look, ...decks]) if (x && typeof x === 'object') for (const k of ['_nightK', '_night', '_nk']) if (typeof x[k] === 'number') x[k] = night; const s = { ...S, powered: !!on, volts: on ? 28 : 0 }; try { for (let i = 0; i < 3; i++) update(s); } catch (e) { console.warn('capture: light of the deck ' + e); } return inPit.map(look); });
    if (world.sky) world.sky.night = was[0]; if (sys.state?.lights) sys.state.lights.panel = was[2]; const glow = []; inPit.forEach((o, i) => { const v0 = shots[0][i]; if (v0) for (const [n, v] of Object.entries(v0)) { const rows = shots.map((x) => x[i]?.[n] ?? v); if (rows.some((x) => x.some((y, k) => Math.abs(y - v[k]) > 1e-5))) glow.push([r.node(o), n, rows.map(arr)]); } });
    const lamps = Object.entries(ac.spr || {}).map(([n, s]) => ({ n, i: r.node(s), s: R(s.userData.size ?? s.scale.x), c: arr((s.userData.color || s.material.color).toArray()), p: arr(s.position.toArray()) })), eyes = (ac.seats || [{ name: '', eye: ac.eye }]).map((s) => [s.name || '', arr(s.eye.toArray ? s.eye.toArray() : s.eye)]);
    const X = cp.pit?.J ? cp.pit : null, xdeck = X ? { ...xparts(X, r), table: glTex(X.pt), lamptable: glTex(X.lt), high: X.lt.image.height, legends: X.J.legends.map((l) => [l.n || '', l.k || '']), start: arr(X.ld), place: r.node(X.group) } : undefined;
    return { civil: window.sim.aircraft, objs, mats: [...own.values()].filter((x) => x[1].length), xdeck, group: group ? r.node(group) : -1, place: group ? arr([...group.position.toArray(), ...group.quaternion.toArray(), ...group.scale.toArray()]) : [], parts, boxes, picks, hits, sheets: [...sheets.values()], states, glow, lamps, spots: [['landing', ac.landingLight], ['taxi', ac.taxiLight]].filter(([, l]) => l).map(([n, l]) => [n, r.node(l)]), eyes, pitch: R(ac.viewPitch ?? cp.viewPitch ?? -0.08), reach: cp.reach ?? 0, props, strings, tables };
  };

  // ---- the frame: state before it, one turn of the game's own loop, then what everything was made of ----
  const task = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
  const begin = (gl) => {
    const r = new Rec(gl), g = (p) => raw.getParameter.call(gl, p), n = (p) => +g(p);
    for (const c of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST, gl.POLYGON_OFFSET_FILL, gl.SAMPLE_ALPHA_TO_COVERAGE]) r.op(raw.isEnabled.call(gl, c) ? OPS.enable : OPS.disable, c);
    r.op(OPS.depthFunc, n(gl.DEPTH_FUNC)); r.op(OPS.depthMask, n(gl.DEPTH_WRITEMASK)); r.op(OPS.colorMask, ...g(gl.COLOR_WRITEMASK).map(Number));
    r.op(OPS.blendFuncSeparate, n(gl.BLEND_SRC_RGB), n(gl.BLEND_DST_RGB), n(gl.BLEND_SRC_ALPHA), n(gl.BLEND_DST_ALPHA)); r.op(OPS.blendEquationSeparate, n(gl.BLEND_EQUATION_RGB), n(gl.BLEND_EQUATION_ALPHA));
    r.op(OPS.cullFace, n(gl.CULL_FACE_MODE)); r.op(OPS.frontFace, n(gl.FRONT_FACE)); r.opf(OPS.polygonOffset, n(gl.POLYGON_OFFSET_FACTOR), n(gl.POLYGON_OFFSET_UNITS));
    r.op(OPS.viewport, ...g(gl.VIEWPORT)); r.op(OPS.scissor, ...g(gl.SCISSOR_BOX)); r.opf(OPS.clearColor, ...g(gl.COLOR_CLEAR_VALUE)); r.opf(OPS.clearDepth, n(gl.DEPTH_CLEAR_VALUE)); r.op(OPS.clearStencil, n(gl.STENCIL_CLEAR_VALUE));
    const cc = ext.call(gl, 'EXT_clip_control'); if (cc) r.op(OPS.clipControl, n(cc.CLIP_ORIGIN_EXT), n(cc.CLIP_DEPTH_MODE_EXT));
    for (const [k, o] of Object.entries(bound)) if (o) { const [u, t] = k.split(':').map(Number); r.op(OPS.activeTexture, u); r.op(OPS.bindTexture, t, r.id('tex', o)); }
    r.op(OPS.activeTexture, unit); r.op(OPS.bindFramebuffer, 0x8d40, r.id('fbo', at.fbDraw)); r.op(OPS.bindVertexArray, r.id('vao', at.vao)); if (at.prog) r.op(OPS.useProgram, r.id('prog', at.prog));
    return r;
  };

  window.__capture = async (name, all = false) => { // all: also what is behind the camera
    const gl = G, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, c = window.sim.composer, render = c.render;
    let shot = null, turns = 0;
    c.render = function (dt) { render.call(this, dt); turns++; if (rec) { shot = new Uint8Array(W * H * 4); const b = raw.getParameter.call(gl, gl.READ_FRAMEBUFFER_BINDING); raw.bindFramebuffer.call(gl, gl.READ_FRAMEBUFFER, null); raw.readPixels.call(gl, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, shot); raw.bindFramebuffer.call(gl, gl.READ_FRAMEBUFFER, b); } };
    for (let t = turns; turns === t;) await task(); // right after a frame
    const shown = []; if (all) window.sim.scene.traverse((o) => { shown.push([o, o.frustumCulled]); o.frustumCulled = false; }); // (objects that come during the frame: as they are)
    const unwatch = watch(window.sim.renderer), ac = window.sim.ac, au = ac?.update; if (au) ac.update = function (dt, s) { window.__state = s; return au.call(this, dt, s); }; rec = begin(gl);
    for (let t = turns; turns === t;) await task();
    const r = rec; rec = null; c.render = render; unwatch(); if (au) ac.update = au; window.sim.renderer.setAnimationLoop(null); for (const [o, f] of shown) o.frustumCulled = f; window.sim.scene.traverse((o) => { r.node(o); });
    await window.__store(name, r, shot, W, H);
    return JSON.stringify({ calls: r.calls, words: r.o.n, textures: r.list.tex.length, buffers: r.list.buf.length, programs: r.list.prog.length, vaos: r.list.vao.length, targets: r.list.fbo.length, nodes: r.nodes.size, cams: r.cams.length, mats: r.mats.size, other: r.other });
  };
  // ---- what everything is made of, as chunks of 32 bit words: tag, number of words, words ----
  const TAG = (t) => t.charCodeAt(0) | (t.charCodeAt(1) << 8) | (t.charCodeAt(2) << 16) | (t.charCodeAt(3) << 24);
  const f16 = (() => { const f = new Float32Array(1), u = new Uint32Array(f.buffer); return (v) => { f[0] = v; const x = u[0], s = (x >>> 16) & 0x8000, e = (x >>> 23) & 255, m = x & 0x7fffff; if (e === 255) return s | 0x7c00 | (m ? 0x200 : 0); const k = e - 112; if (k >= 31) return s | 0x7bff; if (k <= 0) return k < -10 ? s : s | (((m | 0x800000) >> (14 - k)) + 0); return s | (k << 10) | (m >> 13); }; })();
  window.__store = async (name, r, shot, W, H) => {
    window.sim.renderer.setAnimationLoop(null); // (the page is of no further use: its idea of the graphics state is wrong from here on)
    const gl = G, R = (f, ...a) => raw[f].apply(gl, a);
    let parts = [], size = 0, no = 0;
    const send = async () => { if (!size) return; const body = new Blob(parts); parts = []; size = 0; const a = await fetch(`/_dbg/out/${name}.${String(no++).padStart(3, '0')}`, { method: 'PUT', body }); if (!a.ok) throw new Error('store ' + a.status); };
    const chunk = async (tag, ...pieces) => { // numbers, strings and typed arrays
      const out = []; let bytes = 0;
      for (const p of pieces) { const b = p instanceof Out ? p.done() : Array.isArray(p) ? new Uint32Array(p) : p; const u = new Uint8Array(b.buffer, b.byteOffset, b.byteLength); out.push(u); bytes += u.length; if (u.length & 3) { out.push(new Uint8Array(4 - (u.length & 3))); bytes += 4 - (u.length & 3); } }
      parts.push(new Uint32Array([TAG(tag), bytes / 4]), ...out.map((u) => u.slice())); size += bytes + 8; if (size > 6e7) await send();
    };
    const text = (s) => { const b = new TextEncoder().encode(s), l = new Uint32Array(1 + Math.ceil(b.length / 4)); l[0] = b.length; new Uint8Array(l.buffer, 4).set(b); return l; };
    const asFloat = (v) => { const f = new Float32Array([v]); return new Uint32Array(f.buffer)[0]; };
    R('pixelStorei', gl.PACK_ALIGNMENT, 1); R('pixelStorei', gl.PACK_ROW_LENGTH, 0); R('pixelStorei', gl.PACK_SKIP_ROWS, 0); R('pixelStorei', gl.PACK_SKIP_PIXELS, 0); R('bindBuffer', gl.PIXEL_PACK_BUFFER, null);

    await chunk('INFO', [1, W, H], text(name));
    // commands first: they decide which programs and vertex arrays there are
    const init = new Out(), head = new Out(), setU = (o, u) => { // an initial value as a command
      const T = u.type, v = u.v, a = v === null ? [0] : typeof v === 'number' ? [v] : typeof v === 'boolean' ? [+v] : Array.from(v, Number);
      const f = { 0x1406: 1, 0x8b50: 2, 0x8b51: 3, 0x8b52: 4 }[T], m = { 0x8b5a: 32, 0x8b5b: 33, 0x8b5c: 34 }[T], ui = { 0x1405: 21, 0x8dc6: 22, 0x8dc7: 23, 0x8dc8: 24 }[T], i = { 0x8b53: 12, 0x8b54: 13, 0x8b55: 14, 0x8b57: 12, 0x8b58: 13, 0x8b59: 14 }[T] || 11;
      const kind = f || m || ui || i; if (T >= 0x8b65 && T <= 0x8b6a) return; o.i(OPS.uniform, 3 + a.length, u.i, kind, 1); if (kind > 10 && kind < 30) o.i(...a); else o.fl(...a);
    };
    if (!r.pics) r.list.prog.forEach((p, k) => {
      const I = info(p), ch = r.changed.get(p); init.i(OPS.useProgram, 1, k + 1); for (const u of I.u) setU(init, u);
      if (ch?.size) { head.i(OPS.useProgram, 1, k + 1); for (const u of I.u) if (ch.has(u.i)) setU(head, u); }
    });
    // vertex arrays (they name further buffers)
    const vaos = [];
    for (const v of r.list.vao) {
      R('bindVertexArray', v); const w = [vaos.length + 1, r.id('buf', R('getParameter', gl.ELEMENT_ARRAY_BUFFER_BINDING)), 0], g = (i, q) => R('getVertexAttrib', i, q); let n = 0;
      for (let i = 0; i < 16; i++) if (g(i, gl.VERTEX_ATTRIB_ARRAY_ENABLED)) { n++; w.push(i, g(i, gl.VERTEX_ATTRIB_ARRAY_SIZE), g(i, gl.VERTEX_ATTRIB_ARRAY_TYPE), +g(i, gl.VERTEX_ATTRIB_ARRAY_NORMALIZED), +g(i, gl.VERTEX_ATTRIB_ARRAY_INTEGER), g(i, gl.VERTEX_ATTRIB_ARRAY_STRIDE), R('getVertexAttribOffset', i, gl.VERTEX_ATTRIB_ARRAY_POINTER), g(i, gl.VERTEX_ATTRIB_ARRAY_DIVISOR), r.id('buf', g(i, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING))); }
      w[2] = n; vaos.push(w);
    }
    R('bindVertexArray', null);
    for (let k = 0; k < r.list.buf.length; k++) {
      R('bindBuffer', gl.COPY_READ_BUFFER, r.list.buf[k]); const n = R('getBufferParameter', gl.COPY_READ_BUFFER, gl.BUFFER_SIZE), d = new Uint8Array(n); if (n) R('getBufferSubData', gl.COPY_READ_BUFFER, 0, d); await chunk('BUF ', [k + 1, n], d);
    }
    // targets name further textures
    const fbos = r.list.fbo.map((f, k) => { const I = info(f), A = Object.entries(I.att || {}).filter(([, a]) => a), w = [k + 1, A.length]; for (const [a, x] of A) w.push(+a, x.kind, r.id(x.kind === 1 ? 'tex' : 'rb', x.o), x.l, x.layer < 0 ? 0xffffffff : x.layer, x.tt || 0); const d = I.draw || [gl.COLOR_ATTACHMENT0]; w.push(d.length, ...d); return w; });

    // --- textures ---
    const tmpF = R('createFramebuffer'), aniso = ext.call(gl, 'EXT_texture_filter_anisotropic'); ext.call(gl, 'EXT_color_buffer_float');
    const copyProg = (arr) => { const vs = R('createShader', gl.VERTEX_SHADER), fs = R('createShader', gl.FRAGMENT_SHADER), p = R('createProgram');
      R('shaderSource', vs, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID==1?3.0:-1.0,gl_VertexID==2?3.0:-1.0);gl_Position=vec4(p,0.0,1.0);}'); R('shaderSource', fs, `#version 300 es\nprecision highp float; precision highp sampler2DArray; uniform highp ${arr ? 'sampler2DArray' : 'sampler2D'} t; uniform int l; out vec4 o; void main(){ivec2 p=ivec2(gl_FragCoord.xy);o=texelFetch(t,${arr ? 'ivec3(p,l)' : 'p'},0);}`);
      for (const s of [vs, fs]) { R('compileShader', s); R('attachShader', p, s); } R('linkProgram', p); if (!R('getProgramParameter', p, gl.LINK_STATUS)) throw new Error(R('getProgramInfoLog', p)); return p; };
    const copy = {}; const problems = [];
    for (let k = 0; k < r.list.tex.length; k++) {
      const o = r.list.tex[k], I = info(o), t = I.target || gl.TEXTURE_2D; let { f, w, h, d } = I;
      if (r.worldTex?.has(k + 1)) { await chunk('TEXW', [k + 1, t], text(r.worldTex.get(k + 1))); continue; }
      if (!f || !w) { problems.push(`texture ${k + 1} unknown`); await chunk('TEX ', [k + 1, t, 0x8058, 1, 1, 1, 1, 0, 0x2600, 0x2600, 0x812f, 0x812f, 0x812f, 0, 0x203, asFloat(1), 0x1908, 0x1401, 4, 1]); await chunk('TEXD', [k + 1, 0], new Uint8Array(4)); continue; }
      if (f === 0x1908) f = 0x8058; if (f === 0x1907) f = 0x8051;
      const faces = t === gl.TEXTURE_CUBE_MAP ? 6 : 1, layers = faces * (d || 1), arr = t === gl.TEXTURE_2D_ARRAY || t === gl.TEXTURE_3D;
      R('activeTexture', gl.TEXTURE0); R('bindTexture', t, o); const par = (q) => R('getTexParameter', t, q);
      const cmp = par(gl.TEXTURE_COMPARE_MODE), P0 = [par(gl.TEXTURE_MIN_FILTER), par(gl.TEXTURE_MAG_FILTER), par(gl.TEXTURE_WRAP_S), par(gl.TEXTURE_WRAP_T), par(gl.TEXTURE_WRAP_R), cmp, par(gl.TEXTURE_COMPARE_FUNC), asFloat(aniso ? par(aniso.TEXTURE_MAX_ANISOTROPY_EXT) : 1)];
      const depth = [0x81a5, 0x81a6, 0x8cac, 0x88f0, 0x8cad].includes(f), uint = [0x8d7c, 0x8d70, 0x8236, 0x8232, 0x8234, 0x8d76].includes(f), flt = [0x881a, 0x822f, 0x822d, 0x8814, 0x822e, 0x8230, 0x8c3a].includes(f);
      if (I.c?.length && f >= 0x83f0) { // block compressed: as it came
        await chunk('TEX ', [k + 1, t, f, w, h, 1, I.c.length, 3, ...P0, 0, 0, 0, 1]);
        for (let v = 0; v < I.c.length; v++) { const q = I.c[v]; await chunk('TEXC', [k + 1, v, q.w, q.h, q.data.byteLength], new Uint8Array(q.data.buffer, q.data.byteOffset, q.data.byteLength)); } continue;
      }
      let way = 'read', F = gl.RGBA, T = gl.UNSIGNED_BYTE, bpp = 4;
      R('bindFramebuffer', gl.FRAMEBUFFER, tmpF);
      const attach = (l, v = 0) => { if (arr) R('framebufferTextureLayer', gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, o, v, l); else R('framebufferTexture2D', gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, faces === 6 ? 0x8515 + l : gl.TEXTURE_2D, o, v); };
      if (depth) way = 'depth'; else { attach(0); if (R('checkFramebufferStatus', gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) way = 'draw'; }
      if (way === 'read' && uint) { F = gl.RGBA_INTEGER; T = gl.UNSIGNED_INT; bpp = 16; } else if (way === 'read' && flt) { T = [0x8814, 0x822e, 0x8230].includes(f) ? gl.FLOAT : gl.HALF_FLOAT; bpp = T === gl.FLOAT ? 16 : 8; }
      if (way === 'draw') { problems.push(`texture ${k + 1} format 0x${f.toString(16)} ${w}x${h}: copied through a shader`); f = 0x881a; T = gl.HALF_FLOAT; bpp = 8; }
      if (way === 'depth') { F = gl.DEPTH_COMPONENT; T = gl.FLOAT; bpp = 4; if ([0x88f0, 0x8cad].includes(f)) f = 0x8cac; if (cmp) R('texParameteri', t, gl.TEXTURE_COMPARE_MODE, gl.NONE); R('texParameteri', t, gl.TEXTURE_MIN_FILTER, gl.NEAREST); R('texParameteri', t, gl.TEXTURE_MAG_FILTER, gl.NEAREST); }
      const single = way === 'read' && !flt && !uint && (f === 0x8229 || f === 0x822b); if (single) { bpp = f === 0x8229 ? 1 : 2; F = f === 0x8229 ? gl.RED : gl.RG; }
      const own = way === 'read' && I.own && (I.levels || 1) > 1, W0 = w, H0 = h; // (levels that are no plain reduction of the first: the environment map)
      await chunk('TEX ', [k + 1, t, f, w, h, d || 1, I.levels || 1, own ? 2 : I.mips || (I.levels || 1) > 1 ? 1 : 0, ...P0, F, T, bpp, layers]);
      let aux = null;
      for (let v = 0; v < (own ? I.levels : 1); v++) for (let l = 0; l < layers; l++) {
        let data; w = Math.max(1, W0 >> v); h = Math.max(1, H0 >> v);
        if (way === 'read') {
          if (l || v) attach(l, v);
          if (flt || uint) { const q = uint ? new Uint32Array(w * h * 4) : new Float32Array(w * h * 4); R('readPixels', 0, 0, w, h, uint ? gl.RGBA_INTEGER : gl.RGBA, uint ? gl.UNSIGNED_INT : gl.FLOAT, q); if (T === gl.HALF_FLOAT) { data = new Uint16Array(q.length); for (let i = 0; i < q.length; i++) data[i] = f16(q[i]); } else data = q; }
          else { data = new Uint8Array(w * h * 4); R('readPixels', 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data); if (single) { const s = new Uint8Array(w * h * bpp); if (bpp === 1) for (let i = 0; i < s.length; i++) s[i] = data[i * 4]; else for (let i = 0; i < w * h; i++) { s[i * 2] = data[i * 4]; s[i * 2 + 1] = data[i * 4 + 1]; } data = s; } }
        } else {
          if (!aux) { aux = R('createTexture'); R('activeTexture', gl.TEXTURE1); R('bindTexture', gl.TEXTURE_2D, aux); R('texStorage2D', gl.TEXTURE_2D, 1, way === 'depth' ? gl.R32F : gl.RGBA16F, w, h); R('activeTexture', gl.TEXTURE0); }
          R('framebufferTexture2D', gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, aux, 0); const p = (copy[arr] ||= copyProg(arr)); R('useProgram', p); R('uniform1i', R('getUniformLocation', p, 't'), 0); R('uniform1i', R('getUniformLocation', p, 'l'), l);
          for (const c of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) R('disable', c); R('colorMask', true, true, true, true); R('drawBuffers', [gl.COLOR_ATTACHMENT0]); R('viewport', 0, 0, w, h); R('bindSampler', 0, null); R('drawArrays', gl.TRIANGLES, 0, 3);
          const q = new Float32Array(w * h * 4); R('readPixels', 0, 0, w, h, gl.RGBA, gl.FLOAT, q); if (way === 'depth') { data = new Float32Array(w * h); for (let i = 0; i < data.length; i++) data[i] = q[i * 4]; } else { data = new Uint16Array(q.length); for (let i = 0; i < q.length; i++) data[i] = f16(q[i]); }
        }
        if (v) await chunk('TEXM', [k + 1, v, l, w, h], data); else await chunk('TEXD', [k + 1, l], data);
      }
      w = W0; h = H0;
      if (aux) R('deleteTexture', aux);
      R('framebufferTexture2D', gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
      const er = R('getError'); if (er) problems.push(`texture ${k + 1} 0x${f.toString(16)} ${w}x${h}x${d} ${way}: gl error 0x${er.toString(16)}`);
    }
    for (let k = 0; k < r.list.rb.length; k++) { const I = info(r.list.rb[k]); await chunk('RB  ', [k + 1, I.f || 0x8058, I.w || 1, I.h || 1, I.s || 0]); }
    for (const w of fbos) await chunk('FBO ', w);
    for (let k = 0; k < r.list.prog.length; k++) { const I = info(r.list.prog[k]); await chunk('PROG', [k + 1, I.u.length, I.attribs.length], text(I.vs || ''), text(I.fs || ''), ...I.attribs.flatMap(([n, l]) => [[l], text(n)]), ...I.u.map((u) => text(u.name))); }
    for (const w of vaos) await chunk('VAO ', w);
    if (r.pics) for (const [n, o] of r.pics) await chunk('PIC ', text(n), o); else { await chunk('INIT', init); await chunk('HEAD', head); await chunk('CMDS', r.o); await chunk('SHOT', [W, H], shot); }
    const f64 = (l) => new Uint32Array(new Float64Array(l).buffer), scn = new Out(), t32 = (s) => scn.i(...text(String(s).slice(0, 60)));
    const ball = (o) => { // sphere around it in its own space; radius -1: never left out
      const g = o.geometry, k = o.isInstancedMesh || o.isBatchedMesh || o.isSkinnedMesh; if (!g || !o.frustumCulled) return [0, 0, 0, -1];
      try { const h = k ? o : g; if (!h.boundingSphere) h.computeBoundingSphere(); const b = h.boundingSphere; return b && b.radius >= 0 ? [b.center.x, b.center.y, b.center.z, b.radius] : [0, 0, 0, -1]; } catch { return [0, 0, 0, -1]; }
    };
    scn.i(r.nodes.size); // nodes: parent, visible, own matrix, matrix in the world (64 bit numbers), sphere, kind, name
    for (const [o] of r.nodes) { scn.i(o.parent ? r.nodes.get(o.parent) : 0xffffffff, +o.visible); scn.i(...f64(o.matrix.elements), ...f64(o.matrixWorld.elements)); scn.fl(...ball(o)); t32(o.type); t32(o.name || ''); }
    await chunk('SCEN', scn); const cs = new Out(); cs.i(r.cams.length); for (const c of r.cams) { cs.i(c.node < 0 ? 0xffffffff : c.node); cs.fl(c.near ?? 0, c.far ?? 0); cs.i(...f64(c.v), ...text(c.name)); } await chunk('CAMS', cs);
    const ms = new Out(); ms.i(r.mats.size); for (const [m] of r.mats) ms.i(...text(m.type), ...text(m.name || '')); await chunk('MATS', ms);
    try { // moving parts: root, body and cockpit node, levers; per lever: name, from, to, steps, parts; per part: node, at rest + steps x [visible, place, turn, size]
      const R = r.rig || rig(r); if (R) { const o = new Out(); o.i(R.root, R.body < 0 ? 0xffffffff : R.body, R.cockpit < 0 ? 0xffffffff : R.cockpit, R.out.length); for (const d of R.out) { o.i(...text(d.name)); o.fl(d.a, d.b); o.i(d.n, d.nodes.length); for (const q of d.nodes) { o.i(q.id); for (const w of q.rows) o.fl(...w); } } await chunk('RIG ', o);
        const q = new Out(); let many = 0; R.out.forEach((d, l) => { for (const t of d.tints) { many++; q.i(l, t.id, ...text(t.name)); q.i(t.rows[0].length, d.n); for (const w of t.rows) q.fl(...w); } }); await chunk('TINT', [many], q); console.log('capture: moving parts ' + R.out.map((d) => `${d.name} ${d.nodes.length}`).join(', ')); }
    } catch (e) { console.warn('capture: moving parts failed ' + (e.stack || e)); }
    if (r.deck) {
      const j = JSON.stringify(r.deck); console.log(`capture: deck of ${r.deck.civil}: ${r.deck.parts.length} parts, ${r.deck.boxes.length} boxes, ${r.deck.picks.length} picks, ${r.deck.hits.length} zones, ${r.deck.sheets.length} pictures, ${r.deck.glow.length} glowing, ${r.deck.props.length} properties, ${j.length} letters`); await chunk('FGJS', text('cockpit'), text(j));
      const c = new Out(); c.i(r.rig.centres.length); for (const [n, ...m] of r.rig.centres) { c.i(n); c.fl(...m); } await chunk('RIGC', c);
      for (const [what, L] of r.lights) { const o = new Out(); o.i(...text(what), L.length); for (const [k, i, a] of L) { o.i(k, i, r.node(a), a.target ? r.node(a.target) : 0xffffffff); o.fl(a.color.r, a.color.g, a.color.b, a.intensity, a.distance, a.decay, a.angle || 0, a.penumbra || 0); } await chunk('LAMC', o); }
    } else if (r.pics) { await extras(r, chunk, text); await flightgear(r, chunk, text); }
    const cam = window.sim.camera; await chunk('VIEW', new Float32Array([...cam.matrixWorldInverse.elements, ...cam.projectionMatrix.elements, ...cam.position.toArray(), cam.near, cam.far, cam.fov])); await chunk('END ', [0]); await send();
    window.__problems = problems; if (problems.length) console.warn('capture: ' + problems.slice(0, 20).join(' | '));
  };
})();
