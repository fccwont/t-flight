// Writes native/src/strokes.rpp: the letters made of lines (sim/f22/vfont.js) for the native game.
//   node tools/native/strokes.mjs
import fs from 'node:fs';
const src = fs.readFileSync('sim/f22/vfont.js', 'utf8');
const SRC = new Function(src.slice(src.indexOf('const SRC'), src.indexOf('const G = {}')) + '\nreturn SRC;')();
const TR = new Function(src.slice(src.indexOf('const TR'), src.indexOf('export const ADV')) + '\nreturn TR;')();
const q = (s) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const keys = Object.keys(SRC);
let o = `// Letters made of lines, for the displays and the head-up display: every one on a grid 4 wide and 6 high, y down.
// Made by tools/native/strokes.mjs from sim/f22/vfont.js; the list is written there, not here.
class Glyph { double[] x = {}; double[] y = {}; int[] first = {}; }     // the lines one after the other, first = where each begins

final double ADVANCE = 5.6;         // from letter to letter
priv Map<String, Glyph> glyphs = new Map();
priv Map<String, String> twins = new Map();

priv fun add(String name, String lines) {
    var g = new Glyph();
    for (l : lines.split("|")) {
        g.first.add(g.x.length);
        for (p : l.split(" ")) {
            var c = p.split(",");
            g.x.add(c[0].todouble());
            g.y.add(c[1].todouble());
        }
    }
    g.first.add(g.x.length);
    glyphs[name] = g;
}
priv fun begin() {
`;
for (const k of keys) o += `    add(${q(k)}, ${q(SRC[k])});\n`;
for (const [k, v] of Object.entries(TR)) o += `    twins[${q(k)}] = ${q(v)};\n`;
o += `}
// The letter, null when there is none.
Glyph glyph(String c) {
    if (glyphs.length == 0) begin();
    if (glyphs.has(c)) return glyphs[c];
    if (twins.has(c) && glyphs.has(twins[c])) return glyphs[twins[c]];
    return null;
}
// Small letters have no lines of their own; alpha, beta and the like are left as they are.
String capitals(String s) {
    for (i : 0..s.length - 1) {
        String c = s.charat(i);
        if (c >= "a" && c <= "z" || c == "ç" || c == "ğ" || c == "ı" || c == "ö" || c == "ş" || c == "ü") return s.replace("i", "İ").toupper().replace("Α", "α");
    }
    return s;
}
// How wide a text of this height is.
double wide(String s, double h) { return s.length == 0 ? 0.0 : (s.length * ADVANCE - (ADVANCE - 4)) * h / 6; }
`;
fs.writeFileSync('native/src/strokes.rpp', o);
console.log(keys.length, 'letters');
