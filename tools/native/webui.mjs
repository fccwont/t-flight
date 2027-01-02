// The look of the browser game for the desktop game: takes the style sheets, the pages and the icons of flight.html / f22.html apart
// and writes them in a form that is quick to read (native/src/css.rpp, dom.rpp).   node tools/native/webui.mjs
//   native/data/ui/{civil,jets}.css    one rule after the other, the weakest first
//   native/data/ui/{civil,jets}.html   what stands between <body> and </body>
//   native/data/ui/icons.txt           the line icons as strokes on a field of 24 x 24
//   native/data/ui/aircraft.txt        texts about each aircraft: <id>|<name>|<short text>|<what the table shows>...|<note>
//   native/data/ui/tips.txt            the tips of the loading page
//   native/data/ui/lists.txt           the titles of the check lists: <id>|<title>
//   native/data/ui/auto.txt            the airline an aircraft wears with "Otomatik": <aircraft>;<airport>=<paint>;...
import fs from 'node:fs';
const OUT = process.env.OUT || 'native/data/ui', read = (f) => fs.readFileSync(f, 'utf8').replace(/\r/g, '');
fs.mkdirSync(OUT, { recursive: true });

// what a browser does with elements before any style sheet
const PLAIN = `
html, body, div, section, nav, aside, header, p, h1, h2, h3, h4, dl, dt, dd, canvas { display: block; }
table { display: table; } tr { display: table-row; } td, th { display: table-cell; padding: 1px; } th { font-weight: 700; text-align: center; }
b, strong { font-weight: 700; } h1, h2, h3, h4 { font-weight: 700; }
h2 { font-size: 1.5em; margin: 0.83em 0; } h3 { font-size: 1.17em; margin: 1em 0; } h4 { margin: 1.33em 0; } p, dl { margin: 1em 0; } dd { margin-left: 40px; }
small { font-size: 0.8333em; } a { color: inherit; }
button, select, input { display: inline-block; font: 13.3333px 'Segoe UI'; letter-spacing: 0; color: #e6e7e8; white-space: pre; }
button { padding: 1px 6px; text-align: center; border: 2px solid #767676; white-space: normal; cursor: default; }
input { cursor: text; }
`;

// The radio with which friends are called (native/src/comms.rpp) exists only in the desktop game: its button, window, line in the table of the
// keys and look are put into the military page here.
const RADIO = {
  css: `
#radiowin { bottom: 112px; left: 50%; transform: translateX(-50%); width: 660px; }
.rd-row { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.rd-row label { flex: none; font-size: 12px; color: var(--dim); }
.rd-n { flex: none; width: 148px; }
.rd-k { flex: 1; min-width: 0; }
.rd-note { flex: 1; min-width: 0; font-size: 12px; line-height: 1.45; color: var(--dim); }
.rd-note b { display: block; font-size: 15px; font-weight: 600; color: var(--txt); }
.rd-dial { flex: none; display: flex; align-items: flex-end; gap: 4px; }
.rd-dial span { width: 30px; height: 36px; line-height: 34px; text-align: center; font-size: 19px; font-weight: 600; background: var(--bg3); border: 1px solid var(--line2); border-radius: 4px; }
.rd-dial span.now { border-color: var(--acc); }
.rd-dial em { width: 6px; font-size: 20px; line-height: 30px; text-align: center; color: var(--dim); }
.rd-foot { font-size: 12px; color: var(--mute); }
.rd-foot.bad { color: #ffd6d1; }
/* one button more in the bar: its name must not break into two lines, and the buttons stand closer on a middle-sized screen */
#topbar .brand { flex: none; white-space: nowrap; }
@media (max-width: 1640px) {
  #topbar .brand { padding: 0 10px 0 8px; }
  #topbar .sep { margin: 0 2px; }
  #topbar button { gap: 6px; padding: 0 9px; }
}
`,
  put(t) {
    const before = (at, more) => { const i = t.indexOf(at); if (i < 0) throw new Error('f22.html has no ' + at); t = t.slice(0, i) + more + t.slice(i); };
    before('<button data-cmd="checklist"', '<button data-cmd="radio" data-icon="radio" data-key="7" title="Telsiz: destek çağır (7)"><i></i><span>Telsiz</span></button>\n');
    before('<div id="mapwin"', '<div id="radiowin" class="win hidden">\n<div class="title"><i data-icon="radio"></i>Telsiz <span class="sub"></span><span class="x" data-close="radiowin">×</span></div>\n<div class="body"></div>\n</div>\n');
    before('<tr><td>6 · ', '<tr><td>7</td><td>Telsiz: görev frekansına geç (rakamlar veya Enter), sonra kaç uçağın (1-4) neyle (Tab) geleceğini seç, Enter ile çağır. Gelenler korumaları üstüne alır, düşman yoksa yanında uçar</td></tr>\n');
    return t;
  },
};

// ---- properties: name -> [number, kind of value]; the numbers are those of css.rpp ----
const NAMES = 'display:D position:P left:L right:L top:L bottom:L width:L height:L min-width:L max-width:L min-height:L max-height:L margin-top:L margin-right:L margin-bottom:L margin-left:L padding-top:L padding-right:L padding-bottom:L padding-left:L border-top-width:L border-right-width:L border-bottom-width:L border-left-width:L border-top-color:C border-right-color:C border-bottom-color:C border-left-color:C border-radius:L background-color:C background-image:G background-size:Z background-position:Y background-origin:O color:C font-family:F font-size:L font-weight:W line-height:H letter-spacing:L text-align:A white-space:S text-overflow:X overflow-x:V overflow-y:V opacity:N visibility:I z-index:N flex-grow:N flex-shrink:N flex-basis:L flex-direction:R flex-wrap:Q row-gap:L column-gap:L align-items:J align-self:J justify-content:J justify-items:J justify-self:J grid-template-columns:T grid-template-rows:T grid-auto-rows:T grid-column:K grid-row:K aspect-ratio:U box-shadow:B text-shadow:B transform:M transition:E content:c cursor:o pointer-events:e vertical-align:v border-style:b animation:a'.split(' ').map((x) => x.split(':'));
const PROP = Object.fromEntries(NAMES.map(([n, k], i) => [n, [i, k]]));
const LIST = {
  D: ['none', 'block', 'inline', 'inline-block', 'flex', 'grid', 'table', 'table-row', 'table-cell', 'inline-flex'], P: ['static', 'relative', 'absolute', 'fixed'], O: ['padding-box', 'content-box'],
  A: ['left', 'center', 'right'], S: ['normal', 'nowrap', 'pre', 'pre-wrap'], X: ['clip', 'ellipsis'], V: ['visible', 'hidden', 'auto'], I: ['visible', 'hidden'], R: ['row', 'column'], Q: ['nowrap', 'wrap'],
  J: ['normal', 'stretch', 'flex-start', 'center', 'flex-end', 'space-between', 'baseline'], o: ['default', 'pointer', 'text', 'move', 'grab', 'grabbing'], e: ['auto', 'none'], b: ['none', 'solid', 'dotted'],
};
const SAME = { start: 'flex-start', end: 'flex-end', 'space-around': 'space-between', sticky: 'relative', inherit: 'inherit', inline_flex: 'inline-flex', dashed: 'dotted', outset: 'solid' };
const FACES = [[/^['"]?segoe ui/i, 0], [/^bahnschrift/i, 1], [/^'?cascadia/i, 2], [/^(consolas|monospace)/i, 3]];

const num = (v) => String(+(+v).toFixed(4));
// top-level pieces of a text
function parts(t, sep) {
  const out = []; let d = 0, q = '', s = '';
  for (const c of t) {
    if (q) { s += c; if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") q = c;
    if (c === '(') d++; if (c === ')') d--;
    if (!d && (sep === ' ' ? /\s/.test(c) : c === sep)) { if (s.trim() || sep !== ' ') out.push(s.trim()); s = ''; } else s += c;
  }
  if (s.trim()) out.push(s.trim());
  return out;
}
const inside = (t) => t.slice(t.indexOf('(') + 1, t.lastIndexOf(')'));

// ---- lengths: px, em, vw, vh, % added up; c(a|b|c) clamp, m(..) min, M(..) max; a auto, n none, x as wide as the content, i inherited ----
const UNIT = { px: 0, em: 1, vw: 2, vh: 3, '%': 4 };
function sum(t) {
  const v = [0, 0, 0, 0, 0];
  for (const m of t.matchAll(/([+-]?)\s*([\d.]+)(px|em|vw|vh|%)?/g)) v[UNIT[m[3] || 'px']] += (m[1] === '-' ? -1 : 1) * +m[2];
  return v.map(num).join(',').replace(/(,0)+$/, '');
}
function length(t) {
  t = t.trim();
  if (t === 'auto' || t === 'normal') return 'a'; if (t === 'none') return 'n'; if (t === 'max-content') return 'x'; if (t === 'inherit') return 'i';
  if (/^calc\(/.test(t)) return sum(inside(t).replace(/([+-])\s+/g, '$1'));
  const f = t.match(/^(clamp|min|max)\(/);
  if (f) return { clamp: 'c', min: 'm', max: 'M' }[f[1]] + '(' + parts(inside(t), ',').map(length).join('|') + ')';
  if (!/^[+-]?[\d.]+(px|em|vw|vh|%)?$/.test(t)) throw Error('length ' + t);
  return sum(t);
}
const WORDS = { transparent: '#0000', white: '#fff', black: '#000', currentcolor: 'currentcolor' };
// alpha blue green red in one number; "k" = the colour of the text
function colour(t) {
  t = t.trim().toLowerCase(); t = WORDS[t] || t;
  if (t === 'currentcolor') return 'k'; if (t === 'inherit') return 'i';
  let r, g, b, a = 1;
  if (t[0] === '#') { let h = t.slice(1); if (h.length < 5) h = [...h].map((c) => c + c).join(''); [r, g, b] = [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16)); if (h.length > 6) a = parseInt(h.substr(6, 2), 16) / 255; }
  else { const m = inside(t).split(/[\s,/]+/).filter(Boolean).map((x) => parseFloat(x)); if (!/^rgba?\(/.test(t) || m.some(isNaN)) throw Error('colour ' + t); [r, g, b, a = 1] = m; }
  return String(((Math.round(a * 255) << 24) | (b << 16) | (g << 8) | r) >>> 0);
}
const isColour = (t) => /^(#|rgba?\()/.test(t) || t.toLowerCase() in WORDS;
function image(t, base) {
  if (t === 'none') return 'n';
  return parts(t, ',').map((p) => {
    if (/^url\(/.test(p)) { const u = inside(p).replace(/^["']|["']$/g, ''); if (u.startsWith('data:')) return 'i:search:' + colour('#' + u.match(/%23([0-9a-f]+)/)[1]); return 'u:' + new URL(u, 'file:///' + base).pathname.slice(1); }
    if (/^linear-gradient\(/.test(p)) {
      const L = parts(inside(p), ','); let turn = 180; if (/deg$/.test(L[0])) turn = parseFloat(L.shift());
      const S = L.map((x) => { const q = parts(x, ' '); return [colour(q[0]), q[1] ? parseFloat(q[1]) : null]; });
      if (S[0][1] === null) S[0][1] = 0; if (S.at(-1)[1] === null) S.at(-1)[1] = 100;
      S.forEach((s, i) => { if (s[1] === null) { let j = i; while (S[j][1] === null) j++; s[1] = S[i - 1][1] + (S[j][1] - S[i - 1][1]) / (j - i + 1); } });
      return `g:${turn}:` + S.map((s) => s[0] + '@' + num(s[1])).join(':');
    }
    throw Error('image ' + p);
  }).join('|');
}
function tracks(t) {
  if (t === 'none') return 'n';
  return parts(t, ' ').flatMap((p) => {
    if (/^repeat\(/.test(p)) { const [n, ...w] = parts(inside(p), ','); return Array(+n).fill(tracks(w.join(','))); }
    const one = (q) => (/fr$/.test(q) ? 'f' + parseFloat(q) : q === 'auto' ? 'a' : 'p' + length(q));
    if (/^minmax\(/.test(p)) { const [a, b] = parts(inside(p), ','); if (a !== '0') throw Error('minmax ' + p); return ['z' + parseFloat(b)]; }
    return [one(p)];
  }).join(' ');
}
const shadow = (t) => t === 'none' ? 'n' : parts(t, ',').map((s) => { const w = parts(s, ' '), c = w.find(isColour), l = w.filter((x) => /^-?[\d.]/.test(x)).map((x) => num(parseFloat(x))); while (l.length < 4) l.push('0'); return (w.includes('inset') ? 'i' : 'o') + ' ' + l.join(' ') + ' ' + colour(c || '#000'); }).join('|');

const SIDES = ['top', 'right', 'bottom', 'left'];
const four = (t) => { const p = parts(t, ' '); return [p[0], p[1] ?? p[0], p[2] ?? p[0], p[3] ?? p[1] ?? p[0]]; };
// one declaration -> [property, value] pairs with long names
function long(n, v, base) {
  const side = (list) => { const p = parts(v, ' '); let w = '3px', c = 'currentcolor', s = 'none'; if (v === '0' || v === 'none') w = '0'; for (const x of p) { if (isColour(x)) c = x; else if (/^[\d.]/.test(x)) w = x; else s = x; } const o = list.flatMap((k) => [[`border-${k}-width`, w], [`border-${k}-color`, c]]); if (s === 'dotted' || s === 'dashed') o.push(['border-style', 'dotted']); return o; };
  switch (n) {
    case 'margin': case 'padding': return four(v).map((x, i) => [`${n}-${SIDES[i]}`, x]);
    case 'inset': return four(v).map((x, i) => [SIDES[i], x]);
    case 'border': return side(SIDES);
    case 'border-top': case 'border-right': case 'border-bottom': case 'border-left': return side([n.slice(7)]);
    case 'border-width': return four(v).map((x, i) => [`border-${SIDES[i]}-width`, x]);
    case 'border-color': return four(v).map((x, i) => [`border-${SIDES[i]}-color`, x]);
    case 'gap': { const p = parts(v, ' '); return [['row-gap', p[0]], ['column-gap', p[1] ?? p[0]]]; }
    case 'overflow': return [['overflow-x', v], ['overflow-y', v]];
    case 'place-items': return [['align-items', v], ['justify-items', v]];
    case 'flex': if (v === 'none') return [['flex-grow', '0'], ['flex-shrink', '0'], ['flex-basis', 'auto']]; { const p = parts(v, ' '); return [['flex-grow', p[0]], ['flex-shrink', p[1] ?? '1'], ['flex-basis', p[2] ?? '0%']]; }
    case 'grid-column': case 'grid-row': return [[n, v.includes('/') ? v.replace(/\s/g, '').replace('/', ' ') : v + ' 0']];
    case 'font': {
      if (v === 'inherit') return ['font-family', 'font-size', 'font-weight', 'line-height'].map((k) => [k, 'inherit']);
      const m = v.match(/^((?:(?:normal|bold|\d{3})\s+)*)([\d.]+(?:px|em))(?:\/([\d.]+(?:px)?))?\s+(.+)$/); if (!m) throw Error('font ' + v);
      return [['font-weight', m[1].trim() || '400'], ['font-size', m[2]], ['line-height', m[3] || 'normal'], ['font-family', m[4]]];
    }
    case 'background': {
      if (v === 'none') return [['background-color', 'transparent'], ['background-image', 'none']];
      const L = parts(v, ','); const out = [], im = [];
      for (const l of L) {
        let c, rest = [], size = '', at = [];
        for (const w of parts(l.replace(/\([^()]*\)|\s*\/\s*/g, (m) => (m[0] === '(' ? m : ' / ')), ' ')) { if (w === '/') { size = '?'; continue; } if (/^(url|linear-gradient)\(/.test(w)) im.push(w); else if (isColour(w)) c = w; else if (/repeat/.test(w)) rest.push(w); else if (size) size = size === '?' ? w : size + ' ' + w; else at.push(w); }
        if (c) out.push(['background-color', c]); if (at.length) out.push(['background-position', at.join(' ')]); if (size) out.push(['background-size', size]);
      }
      if (!out.some((o) => o[0] === 'background-color')) out.unshift(['background-color', 'transparent']);
      out.push(['background-image', im.length ? im.join(', ') : 'none']);
      return out;
    }
    default: return [[n, v]];
  }
}
const IGNORE = /^(box-sizing|-webkit-|-moz-|user-select|will-change|touch-action|outline|appearance|background-clip|background-repeat|font-variant|font-style|text-decoration|accent-color|border-collapse|scrollbar|container-type|animation|--)/;
function value(n, k, v, base) {
  if (v === 'inherit') return 'i';
  if (LIST[k]) { const w = LIST[k].indexOf(SAME[v] && LIST[k].includes(SAME[v]) ? SAME[v] : v); if (w < 0) throw Error(`${n}: ${v}`); return String(w); }
  switch (k) {
    case 'L': return length(v);
    case 'C': return colour(v);
    case 'N': return v === 'auto' ? '0' : num(v);
    case 'G': return image(v, base);
    case 'Z': return v === 'cover' ? '1' : v === 'contain' ? '2' : '3 ' + length(parts(v, ' ')[0]);
    case 'Y': return parts(v.replace(/center/g, '50%'), ' ').map(length).join(' ');
    case 'F': { const f = FACES.find((x) => x[0].test(v)); if (!f) throw Error('font ' + v); return String(f[1]); }
    case 'W': return v === 'normal' ? '400' : v === 'bold' ? '700' : v;
    case 'H': return v === 'normal' ? 'a' : /px$/.test(v) ? 'p' + parseFloat(v) : 'x' + parseFloat(v);
    case 'T': return tracks(v);
    case 'K': return v;
    case 'U': { if (v === 'auto') return '0'; const [a, b] = v.split('/'); return num(a / b); }
    case 'B': return shadow(v);
    case 'M': return v === 'none' ? 'n' : [...v.matchAll(/(\w+)\(([^)]*)\)/g)].map((m) => { const a = m[2].split(',').map((x) => x.trim()); if (m[1] === 'translate') return `t ${length(a[0])} ${length(a[1] || '0')}`; if (m[1] === 'translateX') return `t ${length(a[0])} 0`; if (m[1] === 'translateY') return `t 0 ${length(a[0])}`; if (m[1] === 'rotate') return 'r ' + parseFloat(a[0]); throw Error('transform ' + v); }).join(' ');
    case 'E': return v === 'none' ? 'n' : parts(v, ',').map((x) => { const w = parts(x, ' '); return w[0] + ' ' + parseFloat(w[1]); }).join(' ');
    case 'c': return v.replace(/^['"]|['"]$/g, '').replace(/^attr\((.*)\)$/, '@$1');
    case 'v': return /px$/.test(v) ? 'p' + parseFloat(v) : v === 'top' ? 't' : v === 'middle' ? 'm' : 'b';
  }
  throw Error('kind ' + k);
}

// ---- selectors ----
const STATES = { hover: 'h', active: 'A', focus: 'f', 'focus-visible': 'V', disabled: 'D', 'first-child': 'F', 'last-child': 'L', empty: 'E' };
function compound(t) { // div#id.class[attr=val]:hover::before -> d;t=..;i=..;c=..
  const out = []; let weight = [0, 0, 0], s = t;
  const eat = (re) => { const m = s.match(re); if (m) s = s.slice(m[0].length); return m; };
  while (s) {
    let m;
    if ((m = eat(/^\*/))) continue;
    if ((m = eat(/^[a-zA-Z][\w-]*/))) { out.push('t=' + m[0].toLowerCase()); weight[2]++; continue; }
    if ((m = eat(/^#([\w-]+)/))) { out.push('i=' + m[1]); weight[0]++; continue; }
    if ((m = eat(/^\.([\w-]+)/))) { out.push('c=' + m[1]); weight[1]++; continue; }
    if ((m = eat(/^\[([\w-]+)(?:=["']?([^\]"']*)["']?)?\]/))) { out.push(m[2] === undefined ? 'a=' + m[1] : `v=${m[1]}:${m[2]}`); weight[1]++; continue; }
    if ((m = eat(/^::?(before|after|placeholder)/))) { out.push('P=' + m[1]); weight[2]++; continue; }
    if ((m = eat(/^:not\(([^()]*(?:\[[^\]]*\])?[^()]*)\)/))) { const [q, w] = compound(m[1]); for (const x of q) out.push('!' + x); weight = weight.map((a, i) => a + w[i]); continue; }
    if ((m = eat(/^:nth-child\((\d+)\)/))) { out.push('N=' + m[1]); weight[1]++; continue; }
    if ((m = eat(/^:([\w-]+)/))) { if (m[1] === 'root') { out.push('t=html'); weight[1]++; continue; } if (!(m[1] in STATES)) return null; out.push(STATES[m[1]]); weight[1]++; continue; }
    return null; // (scroll bars, sliders: drawn by hand)
  }
  return [out, weight];
}
function selector(t) {
  t = t.replace(/#home:has\(#home-resume\.hidden\)/, '#home.cover').replace(/body:has\(> #home:not\(\.hidden\)\)/, 'body.athome').replace(/body:has\(> #menu:not\(\.hidden\)\)/, 'body.atmenu').replace(/:scope\s*/, '');
  const toks = t.replace(/\s*([>+])\s*(?![^(]*\))/g, ' $1').split(/\s+(?![^(]*\))/).filter(Boolean); let w = [0, 0, 0]; const out = [];
  for (let c of toks) {
    let k = 'd'; if (c[0] === '>' || c[0] === '+') { k = c[0]; c = c.slice(1); }
    const q = compound(c); if (!q) return null;
    out.push([k, ...q[0]].join(';')); w = w.map((a, i) => a + q[1][i]);
  }
  return [out.join(' '), w[0] * 10000 + w[1] * 100 + w[2]];
}
// a:is(b, c) d -> two selectors
function spread(t) {
  let at = t.indexOf(':is('); if (at < 0) return [t];
  let d = 0, e = at + 3; for (; e < t.length; e++) { if (t[e] === '(') d++; if (t[e] === ')' && !--d) break; }
  return parts(t.slice(at + 4, e), ',').flatMap((x) => spread(t.slice(0, at) + x + t.slice(e + 1)));
}

function sheet(list) {
  const rules = [], vars = {}; let order = 0;
  const run = (text, base, media) => {
    let i = 0;
    while (i < text.length) {
      const o = text.indexOf('{', i); if (o < 0) break;
      const head = text.slice(i, o).trim(); let d = 1, e = o + 1;
      for (; e < text.length && d; e++) { if (text[e] === '{') d++; if (text[e] === '}') d--; }
      const body = text.slice(o + 1, e - 1); i = e;
      if (head.startsWith('@media')) { run(body, base, head.slice(6).split(',').map((m) => { const q = m.match(/max-(width|height):\s*(\d+)px/); return q[1][0] + q[2]; }).join('|')); continue; }
      if (head.startsWith('@')) continue;
      const D = parts(body, ';').filter(Boolean).map((x) => { const c = x.indexOf(':'); return [x.slice(0, c).trim(), x.slice(c + 1).trim()]; });
      const own = Object.fromEntries(D.filter((x) => x[0].startsWith('--')));
      if (head === ':root') Object.assign(vars, own);
      rules.push({ head, D, base, media, order: order++, own });
    }
  };
  for (const [text, base] of list) run(text.replace(/\/\*[\s\S]*?\*\//g, ''), base, '-');
  const solve = (v, own) => { for (let n = 0; n < 6 && v.includes('var('); n++) v = v.replace(/var\((--[\w-]+)\)/g, (m, k) => own[k] ?? vars[k] ?? (k === '--ldx' ? '13vw' : (() => { throw Error('no ' + k); })())); return v; };
  const out = [], bad = new Set();
  for (const r of rules) {
    const plain = [], strong = [];
    for (const [n, v0] of r.D) {
      if (IGNORE.test(n) || !v0) continue;
      const hard = /!important/.test(v0), v = solve(v0.replace(/\s*!important/, ''), r.own);
      for (const [k, x] of long(n, v, r.base)) {
        if (IGNORE.test(k)) continue;
        if (!(k in PROP)) { bad.add(`${k}: ${x}`); continue; }
        try { (hard ? strong : plain).push(`${PROP[k][0]}${PROP[k][1]} ${value(k, PROP[k][1], x, r.base)}`); } catch (e) { bad.add(`${r.head} { ${k}: ${x} } ${e.message}`); }
      }
    }
    for (const s of parts(r.head, ',').flatMap(spread)) {
      const q = selector(s); if (!q) { if (!/webkit|focus-visible|option/.test(s)) bad.add('selector ' + s); continue; }
      if (plain.length) out.push([q[1], r.order, r.media, q[0], plain]);
      if (strong.length) out.push([q[1] + 1e7, r.order, r.media, q[0], strong]);
    }
  }
  if (bad.size) console.log('left out:\n  ' + [...bad].join('\n  '));
  out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return out.map((r) => `@ ${r[2]} ${r[3]}\n${r[4].join('\n')}`).join('\n') + '\n';
}
const ui = [read('sim/ui/ui.css'), 'sim/ui/ui.css'], theme = [read('sim/ui/theme.css'), 'sim/ui/theme.css'];
// what a browser does by itself counts less than any rule: every selector of PLAIN is one name, the rest of the sheets begins with "*"
fs.writeFileSync(OUT + '/civil.css', sheet([[PLAIN, ''], ui, theme]));
fs.writeFileSync(OUT + '/jets.css', sheet([[PLAIN, ''], ui, theme, [read('sim/f22/f22.css'), 'sim/f22/f22.css'], [RADIO.css, '']]));

// ---- pages ----
for (const [from, to] of [['flight.html', 'civil'], ['f22.html', 'jets']]) {
  let t = read(from); t = t.slice(t.indexOf('<body>') + 6, t.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/\s*\n\s*/g, '\n').trim();
  if (to === 'jets') t = RADIO.put(t);
  fs.writeFileSync(`${OUT}/${to}.html`, t + '\n');
}

// ---- icons: strokes on 24 x 24 ----
function strokes(svg) {
  const L = [];
  const curve = (p, x1, y1, x2, y2, x, y) => { const [x0, y0] = p.at(-1), n = 10; for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; p.push([u ** 3 * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x, u ** 3 * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y]); } };
  const arc = (p, rx, ry, big, sweep, x, y) => { // (no leaning ellipses here)
    const [x0, y0] = p.at(-1), dx = (x0 - x) / 2, dy = (y0 - y) / 2, l = (dx / rx) ** 2 + (dy / ry) ** 2; if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
    const k = (big === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * dy * dy - ry * ry * dx * dx) / (rx * rx * dy * dy + ry * ry * dx * dx)));
    const cx = (k * rx * dy) / ry + (x0 + x) / 2, cy = (-k * ry * dx) / rx + (y0 + y) / 2, a = Math.atan2((y0 - cy) / ry, (x0 - cx) / rx); let b = Math.atan2((y - cy) / ry, (x - cx) / rx) - a;
    if (sweep && b < 0) b += 2 * Math.PI; if (!sweep && b > 0) b -= 2 * Math.PI;
    const n = Math.max(3, Math.ceil(Math.abs(b) / 0.25)); for (let i = 1; i <= n; i++) p.push([cx + rx * Math.cos(a + (b * i) / n), cy + ry * Math.sin(a + (b * i) / n)]);
  };
  for (const m of svg.matchAll(/<(path|circle|rect) ([^>]*)\/>/g)) {
    const A = Object.fromEntries([...m[2].matchAll(/([\w-]+)="([^"]*)"/g)].map((x) => [x[1], x[2]]));
    if (m[1] === 'circle') { const p = [[+A.cx + +A.r, +A.cy]]; arc(p, +A.r, +A.r, 0, 1, +A.cx - A.r, +A.cy); arc(p, +A.r, +A.r, 0, 1, +A.cx + +A.r, +A.cy); p.pop(); L.push([p, 1]); continue; }
    if (m[1] === 'rect') { const x = +A.x, y = +A.y, w = +A.width, h = +A.height, r = +(A.rx || 0), p = [[x + r, y]]; p.push([x + w - r, y]); if (r) arc(p, r, r, 0, 1, x + w, y + r); p.push([x + w, y + h - r]); if (r) arc(p, r, r, 0, 1, x + w - r, y + h); p.push([x + r, y + h]); if (r) arc(p, r, r, 0, 1, x, y + h - r); p.push([x, y + r]); if (r) arc(p, r, r, 0, 1, x + r, y); L.push([p, 1]); continue; }
    const T = [...A.d.matchAll(/([a-zA-Z])|(-?(?:\d+\.?\d*|\.\d+))/g)].map((x) => x[1] || +x[2]); let i = 0, c = '', p = null, last = null, at = [0, 0];
    const go = (x, y) => { p.push([x, y]); at = [x, y]; };
    while (i < T.length) {
      if (typeof T[i] === 'string') c = T[i++]; const r = c === c.toLowerCase(), X = (v) => (r ? at[0] + v : v), Y = (v) => (r ? at[1] + v : v);
      const C = c.toUpperCase();
      if (C === 'Z') { L.at(-1)[1] = 1; at = p[0]; p = null; continue; }
      if (C === 'M') { const q = [X(T[i++]), Y(T[i++])]; p = [q]; at = q; L.push([p, 0]); c = r ? 'l' : 'L'; continue; }
      if (!p) { p = [at]; L.push([p, 0]); }
      if (C === 'L') go(X(T[i++]), Y(T[i++]));
      else if (C === 'H') go(X(T[i++]), at[1]);
      else if (C === 'V') go(at[0], Y(T[i++]));
      else if (C === 'C' || C === 'S') { let x1, y1; if (C === 'C') { x1 = X(T[i++]); y1 = Y(T[i++]); } else [x1, y1] = last ? [2 * at[0] - last[0], 2 * at[1] - last[1]] : at; const x2 = X(T[i++]), y2 = Y(T[i++]), x = X(T[i++]), y = Y(T[i++]); curve(p, x1, y1, x2, y2, x, y); last = [x2, y2]; at = [x, y]; continue; }
      else if (C === 'A') { const rx = T[i++], ry = T[i++]; i++; // the two flags may be written together with what follows: "0 0 1", "10"
        const big = T[i++], sw = T[i++], x = X(T[i++]), y = Y(T[i++]); arc(p, rx, ry, big, sw, x, y); at = [x, y]; }
      else throw Error('path ' + c);
      last = null;
    }
  }
  return L.map(([p, shut]) => (shut ? 'z' : '-') + p.map((q) => num(q[0].toFixed(3)) + ',' + num(q[1].toFixed(3))).join(' ')).join(';');
}
const src = read('sim/ui/icons.js'), icons = [...src.slice(src.indexOf('const P = {'), src.indexOf('};')).matchAll(/^\s*(\w+): '(.*)',?$/gm)].map((m) => [m[1], m[2]]);
icons.push(['radio', '<path d="M12 11v10M8.5 21h7"/><circle cx="12" cy="8" r="2"/><path d="M7.8 12.2a6 6 0 0 1 0-8.4M16.2 3.8a6 6 0 0 1 0 8.4"/>']); // (the radio of the desktop game)
icons.push(['search', '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>']);
icons.push(['locate', '<circle cx="12" cy="12" r="6.75"/><path d="M12 1.5v4.5M12 18v4.5M1.5 12h4.5M18 12h4.5"/>']); // (the small sight of the check lists, on their field of 16 x 16)
fs.writeFileSync(OUT + '/icons.txt', icons.map(([n, s]) => n + '|' + strokes(s)).join('\n') + '\n');
// what the pages say about the aircraft (tables in sim/ui/menus.js, sim/f22/main.js and sim/f22/roster.js)
{
  const menus = read('sim/ui/menus.js'), jets = read('sim/f22/main.js'), main = read('sim/main.js'), roster = read('sim/f22/roster.js');
  const cut = (src, a, b) => { const i = src.indexOf(a); if (i < 0) throw new Error('not found: ' + a); return src.slice(i, src.indexOf(b, i) + b.length); };
  const run = (code) => new Function(code)();
  const { AC_NAMES, AC_SPECS, SPEC } = run(cut(menus, 'const AC_NAMES', '};') + cut(menus, 'const AC_SPECS', '};') + cut(menus, 'const SPEC', '\n};') + 'return { AC_NAMES, AC_SPECS, SPEC };');
  const notes = Object.fromEntries([...menus.matchAll(/if \(this\.acSel === '(\w+)'\) msgs\.push\('(.*)'\);/g)].map((m) => [m[1], m[2].replace(/\\'/g, "'")]));
  const info = run('const FIGHTERS = {}; ' + [...roster.matchAll(/^  (\w+): \{[\s\S]*?\binfo: (\[[^\]]*\])/gm)].map((m) => `FIGHTERS.${m[1]} = { info: ${m[2]} };`).join('') + cut(jets, 'const SPEC', '\n  };') + 'return SPEC;');
  const lines = Object.keys(AC_NAMES).map((k) => [k, AC_NAMES[k], AC_SPECS[k] || '', ...SPEC[k], notes[k] || '']);
  for (const k of Object.keys(info)) lines.push([k, '', '', ...info[k], '']);
  fs.writeFileSync(OUT + '/aircraft.txt', lines.map((l) => l.join('|')).join('\n') + '\n');
  fs.writeFileSync(OUT + '/lists.txt', [...main.matchAll(/^  (\w+): \{ name: '[^']*', checklist: '([^']*)' \}|, (\w+): \{ name: '[^']*', checklist: '([^']*)' \}/gm)].map((m) => `${m[1] || m[3]}|${m[2] || m[4]}`).join('\n') + '\n');
  fs.writeFileSync(OUT + '/tips.txt', run(cut(main, 'const LOAD_TIPS', '];') + 'return LOAD_TIPS;').join('\n') + '\n');
}
// the airline that is at home at an airport (turkishLiveryFor in sim/aircraft/liveries.js, its texts cut out: the file itself needs a browser)
{
  const src = read('sim/aircraft/liveries.js'), at = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a))), more = src.match(/^import MORE from '(.+)';$/m);
  const code = (more ? `import MORE from '${new URL(more[1], 'file:///' + process.cwd().replace(/\\/g, '/') + '/sim/aircraft/liveries.js').href}';\n` : '') + "const BASE = '';\n" + at('const L = (model', 'const cache = new Map()') + at('const HUB = {', '\n}\n') + '\n}\n';
  const m = await import('data:text/javascript,' + encodeURIComponent(code)), codes = fs.readFileSync('native/data/airports.txt', 'utf8').split('\n').map((l) => l.split(';')[0]).filter((c) => /^LT/.test(c));
  fs.writeFileSync(OUT + '/auto.txt', Object.keys(m.LIVERIES).filter((k) => m.carriersOf(k).length && m.playerLiveries(k).length > 1).map((k) => [k, ...codes.map((c) => `${c}=${m.turkishLiveryFor(k, c)}`)].join(';')).join('\n') + '\n');
}
for (const f of fs.readdirSync(OUT)) console.log(f, fs.statSync(OUT + '/' + f).size);
