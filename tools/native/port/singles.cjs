// The small aircraft with glass displays: Vision Jet, Cirrus SR22, Grob 120 (the logic of their cockpits is written by hand).
const D = 'sim/aircraft/';
const pick = [/g\[(\w+) \? 'lineTo' : 'moveTo'\]\(([^;]*)\); \}/g, (m, i, x) => `if (${i}) g.lineTo(${x}); else g.moveTo(${x}); }`];
const rose = [/\{ 0: 'N', 90: 'E', 180: 'S', 270: 'W' \}\[(\w+)\] \|\| \1 \/ 10/g, (m, a) => `this.rose(${a})`];
const station = [[/if \(!\/VOR\|NDB\/\.test\(q\.type \|\| ''\)\) continue;/g, "if (q.type !== 'VOR' && q.type !== 'VORDME' && q.type !== 'NDB') continue;"], [/\/VOR\/\.test\(q\.type\)/g, "(q.type !== 'NDB')"]];
const map = [[/ g\.imageSmoothingEnabled = true;/g, ''], [/g\.drawImage\(this\.map, /g, 'g.drawImage(this.mapS.picture, '], ...station, pick];
const wind = [/const w = this\.sys\.wind; if \(!Array\.isArray\(w\)\) return null;/, 'const w = this.fm.wind;'];
const armed = [/\(r\.ap\.armed \|\| \[\]\)\.join\(' '\)/g, 'r.ap.armed'];
const push = [/q = \(c, t, k\) => c && out\.push\(\[t, k\]\)/, 'q = (c, t, k) => { if (c) out.push([t, k]); }'];
const corners = [/c\.forEach\(\(p, i\) => \(i \? g\.lineTo\(p\[0\], p\[1\]\) : g\.moveTo\(p\[0\], p\[1\]\)\)\);/g, 'g.moveTo(c[0][0], c[0][1]); for (let i = 1; i < 4; i++) g.lineTo(c[i][0], c[i][1]);'];
const scale = [/, right, fmt\) \{/, ', right, div = 1) {'], scaled = [/fmt \? fmt\(q\) : q/g, 'q / div'], hundreds = [/, \(q\) => q \/ 100\)/g, ', 100)'], ones = [/, \(q\) => q\)/g, ')'];
const third = [/v\.vfe\?\.\[2\] \?\? (\d+)/g, (m, x) => `this.third(${x})`];
// the colours under names of their own (C.w would become W, and W is the width)
const NAME = { w: 'white', c: 'cyan', g: 'green', m: 'magenta', y: 'yellow', r: 'red', d: 'grey', bg: 'ground' };
const colours = [[/const C = \{([^}]*)\};/, (m, x) => `const C = {${x.replace(/(\w+): '/g, (q, k) => `${NAME[k] || k}: '`)}};`], [/\bC\.(w|c|g|m|y|r|d|bg)\b/g, (m, k) => 'C.' + NAME[k]]];
const OWN = { rose: 'fun(num):text', third: 'fun(num):num' };
const HELP = `String rose(double a) { return a == 0 ? "N" : a == 90 ? "E" : a == 180 ? "S" : a == 270 ? "W" : say.whole(a / 10); }
double third(double other) { return sys.vfe.length > 2 ? sys.vfe[2] : other; }
`;
module.exports = {
  records: {},
  out: 'native/src',
  files: [
    { js: D + 'sf50/sf50Displays.js', packs: ['touch', 'groundmap', 'spec'], patch: [...colours, rose, ...map, wind, armed, push, corners, scale, scaled, hundreds, ones, third,
      ['if (c.some((p) => !p)) continue;', 'if (!c[0] || !c[1] || !c[2] || !c[3]) continue;'],
      [/    const sky = g\.createLinearGradient[^\n]*\n[^\n]*\n[^\n]*\n[^\n]*\n/, "    g.fillStyle = '#0b3f8f'; g.fillRect(-R, -90 * ppd - h, 2 * R, 56 * ppd + h); g.shade(-R, -34 * ppd, 2 * R, 25.5 * ppd, '#0b3f8f', '#3f86cf', 24); g.shade(-R, -8.5 * ppd, 2 * R, 8.5 * ppd, '#3f86cf', '#9cc3e4', 24);\n    g.shade(-R, 0, 2 * R, 4.68 * ppd, '#8c8a62', '#6d6a3c', 12); g.shade(-R, 4.68 * ppd, 2 * R, 21.32 * ppd, '#6d6a3c', '#4a3a1d', 24); g.fillStyle = '#4a3a1d'; g.fillRect(-R, 26 * ppd, 2 * R, 64 * ppd + h);\n"],
      ['drawPFD(r) {\n    const { g, W, H } = this.pfd, st = this.sys.state; g.setTransform(1, 0, 0, 1, 0, 0);', 'drawPFD(g, r) {\n    const W = 1024, H = 643, st = this.sys.state;'],
      ['drawMFD(r) {\n    const { g, W, H } = this.mfd, st = this.sys.state; g.setTransform(1, 0, 0, 1, 0, 0);', 'drawMFD(g, r) {\n    const W = 1024, H = 643, st = this.sys.state;'],
      ['drawSTBY(r) {\n    const { g, W, H } = this.stby; g.setTransform(1, 0, 0, 1, 0, 0);', 'drawSTBY(g, r) {\n    const W = 256, H = 256;'],
      ['drawGTC(q, i, r) {\n    const { g, W, H } = q, st = this.sys.state, sys = this.sys; g.setTransform(1, 0, 0, 1, 0, 0);', 'drawGTC(g, i, r) {\n    const W = 560, H = 337, st = this.sys.state, sys = this.sys;'], ['q.buttons = []; ', 'this.fresh(i); '],
      ['this.flash && this.flash.i === i && this.flash.k === t && this.t - this.flash.t < 0.25', 'this.flashI === i && this.flashK === t && this.t - this.flashT < 0.25'],
      [/const gr = g\.createLinearGradient\(0, y, 0, y \+ h\);[^;]*;[^;]*; g\.fillStyle = gr;/, "g.fillStyle = press ? '#4d7e9e' : on ? '#1d4f32' : '#23292e';"],
      [/q\.buttons\.push\(\{[\s\S]*?\} \}\);/, 'this.spot(i, x / W, y / H, w / W, h / H, sub ? `${t} ${sub}` : t, t, act);'],
      [/    const go = [^\n]*\n/, ''], [/go\('(\w+)'\)/g, (m, x) => `() => { this.page[i] = '${x}'; }`],
      [/const s = \(d\) => \(\) => sys\.set\('altimeter\.baro'[^;]*; /, ''], [/, s\((-?[\d.]+)\)\)/g, (m, x) => `, () => this.turnBaro(${x}))`],
      ['String(st.xpdr.code)[k]', 'st.xpdr.code.charAt(k)'], [/st\[k\]/g, 'st.radio(k)'], ["r.fuelTanks.sideCapacity || 1000", 'r.tankCap'], ['dg, unit) =>', 'dg) =>'], [' if (unit) g.fillText(unit, x, y - 20);', ''],
      ['const on = r.ap?.on, la = r.ap?.lateral, ve = r.ap?.vertical, ar = r.ap?.armed || [];', 'const on = r.ap.on, la = r.ap.lateral, ve = r.ap.vertical, ar = r.ap.armed;'], ['r.caps, ', 'this.caps(), '],
      [/r\.ap\.vsTarget/g, 'st.ap.vsTarget'], ['g.translate(122, 128); g.rotate(-r.bank * DEG);', 'g.save(); g.translate(122, 128); g.rotate(-r.bank * DEG);'], ["g.stroke(); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#ffe100';", "g.stroke(); g.restore(); g.fillStyle = '#ffe100';"],
      [/\n[^\n]*pg !== 'xpdr' && pg !== 'home'[^\n]*/, '']],
      hints: { 'q.c': 'bool', 'box.t': 'text', 'drawGTC.i': 'int', 'B.t': 'text', 'B.sub': 'text', 'B.on': 'bool', 'B.act': 'fun()', 'B.col': 'colour', 'b.t': 'text', 'label.t': 'text', 'label.col': 'colour', 'tag.t': 'text', 'tag.col': 'colour', 'row.b': 'text', 'row.col': 'colour', 'band.col': 'colour' },
      classes: { SF50Displays: { skip: ['constructor', 'update', 'touch', '_terrain', 'button', 'dispose'], fields: { sys: 'systems', fm: 'flight', world: 'world', range: 'int', t: 'num', dIas: 'num', mapS: 'groundmap', page: 'text[]', flashI: 'int', flashK: 'text', flashT: 'num' }, own: { ...OWN, caps: 'fun():bool', fresh: 'fun(int)', spot: 'fun(int,num,num,num,num,text,text,fun())', turnBaro: 'fun(num)' },
        code: HELP + `bool caps() { return sys.flagged("caps"); }
touch.Spot[][] spots = {{}, {}, {}}; fun() again = null; double before = mx.NIL;
fun begin(systems.Systems s, outer.World w) {
    sys = s;
    fm = s.f;
    world = w;
    mapS = new groundmap.GroundMap();
    range = 3;
    page = {"home", "radio", "ap"};
    flashI = -1;
    flashT = -9;
}
fun fresh(int i) { spots[i] = {}; }
fun spot(int i, double x, double y, double w, double h, String name, String key, fun() act) {
    spots[i].add(new touch.Spot(x, y, w, h, name, () -> {
        flashI = i;
        flashK = key;
        flashT = t;
        act();
        if (again != null) again();
    }));
}
touch.Spot under(int i, double u, double v) {
    for (q : spots[i]) if (q.holds(u, v)) return q;
    return null;
}
fun turnBaro(double d) { sys.set("altimeter.baro", mx.round(mx.clamp(sys.st.baro + d, 28.1, 31) * 100) / 100); }
// The change of the airspeed and the picture of the ground.
fun step(double dt, systems.Readings r, double ground) {
    t += dt;
    double k = min(1.0, dt * 2);
    dIas += ((r.ias - (mx.some(before) ? before : r.ias)) / max(dt, 0.001) - dIas) * k;
    before = r.ias;
    if (ground > 0) mapS.step(world, fm.pos, RANGES[range] * NM * ground);
}` } } },
    { js: D + 'sr22/sr22Displays.js', packs: ['touch', 'spec', 'navaid', 'switches'], patch: [...colours, rose, ...map, armed, push, [/r\.ap\.vsTarget/g, 'st.ap.vsTarget'], [/this\.page\b/g, 'this.leaf'],
      ['drawPFD(r) {\n    const { g } = this.pfd, st = this.sys.state; g.setTransform(1, 0, 0, 1, 0, 0);', 'drawPFD(g, r) {\n    const st = this.sys.state;'],
      ['drawMFD(r) {\n    const { g } = this.mfd, st = this.sys.state; g.setTransform(1, 0, 0, 1, 0, 0);', 'drawMFD(g, r) {\n    const st = this.sys.state;'],
      ['drawSTBY(r) {\n    const { g } = this.stby, h = 194, cy = 97, st = this.sys.state; g.setTransform(1, 0, 0, 1, 0, 0);', 'drawSTBY(g, r) {\n    const h = 194, cy = 97, st = this.sys.state;'],
      ['vfe = v.vfe || [], ', ''], ['vfe[2] ?? 104', 'this.third(104)'],
      [/\[\['nav1', 'nav2', 2, 8, 12\], \['com1', 'com2', 3, W - 254, W - 250\]\]\.forEach\(\(\[a, b, d, x\]\) => \[a, b\]\.forEach\(\(k, i\) => \{ ([^\n]*) \}\)\);/, (m, x) => `for (const [a, b, d, x] of [['nav1', 'nav2', 2, 8], ['com1', 'com2', 3, W - 254]]) for (let i = 0; i < 2; i++) { const k = i ? b : a; ${x} }`], [/st\[k\]/g, 'st.radio(k)'],
      ['k.on?.()', 'k.on()'], ['st.engine.pump', "this.sys.flagged('engine.pump')"], ['r.caps, ', 'this.caps(), '],
      [/g\.beginPath\(\); (\[\[0, -20\][^\n]*?\]\])\.forEach\(\(\[x, y\], i\) => [^;]*;/, (m, l) => `const f = small ? 0.7 : 1; g.beginPath(); g.moveTo(0, -20 * f); for (const [x, y] of ${l}) g.lineTo(x * f, y * f);`],
      ["st.fuel.selector === (i ? 'RIGHT' : 'LEFT')", "this.sys.amount('fuel.selector') === (i ? 2 : 1)"], [/\+r\.oilPress\b/, 'r.oilPressure'], [/\+r\.oilTemp\b/, 'r.oilTemp'],
      ['if (this._q0 == null || q > this._q0)', 'if (q > this._q0)'], ['this._engine(g, r, E, top, W - E, yb - top)', 'this._engine(g, r, E, top, W - E)']],
      hints: { 'q.c': 'bool', '_box.t': 'text', '_box.col': 'colour', '_softkeys.scr': 'int', 'T.t': 'text', 'T.col': 'colour', 'tx.t': 'text', 'tx.col': 'colour', 'label.t': 'text', 'label.col': 'colour', 'tag.t': 'text', 'tag.col': 'colour', 'row.b': 'text', 'row.col': 'colour', 'band.col': 'colour' },
      classes: { SR22Displays: { skip: ['constructor', 'key', 'update', 'dispose'], fields: { keys: 'soft[][]', pressed: 'int[]', pressT: 'num[]', leaf: 'text', inset: 'bool', topo: 'bool', showAlerts: 'bool', timing: 'bool', clean: 'int', timer: 'num', leanMax: 'num', _q0: 'num' },
        code: `systems.Readings now;
fun start(systems.Systems s, outer.World w) {
    begin(s, w);
    now = s.r;
    leaf = "map";
    topo = true;
    pressed = {-1, -1};
    pressT = {0, 0};
    var st = s.st;
    var none = new touch.Soft();
    touch.Soft[] one = {};
    one.add(none);
    one.add(new touch.Soft("INSET", () -> { inset = !inset; }, () -> inset));
    one.add(none);
    one.add(new touch.Soft("NAV1⇄", () -> { s.press("nav1.swap"); }));
    one.add(new touch.Soft("OBS", () -> { if (now.nav1.valid && !now.nav1.loc) s.set("nav1.obs", navaid.wrap360(now.nav1.radial)); }));
    one.add(new touch.Soft("STD", () -> { s.set("altimeter.baro", 29.92); }, () -> abs(st.baro - 29.92) < 0.005));
    one.add(none);
    one.add(new touch.Soft("XPDR", () -> { s.set("xpdr.mode", switches.MODES[(st.mode + 1) % 4]); }, () -> st.mode == switches.ALT));
    one.add(new touch.Soft("IDENT", () -> { s.press("xpdr.ident"); }, () -> now.ident));
    one.add(new touch.Soft("TMR", () -> { if (timing) timing = false; else if (timer > 0) timer = 0; else timing = true; }, () -> timing));
    one.add(none);
    one.add(new touch.Soft("ALERTS", () -> { showAlerts = !showAlerts; }, () -> showAlerts));
    touch.Soft[] two = {};
    two.add(none);
    two.add(new touch.Soft("ENGINE", () -> { leaf = "engine"; }, () -> leaf == "engine"));
    two.add(new touch.Soft("MAP", () -> { leaf = "map"; }, () -> leaf == "map"));
    two.add(none);
    two.add(new touch.Soft("LEAN", () -> { leaf = "engine"; leanMax = leanMax > 0 ? 0 : 1; }, () -> leanMax > 0));
    two.add(none);
    two.add(new touch.Soft("TOPO", () -> { topo = !topo; }, () -> topo));
    two.add(new touch.Soft("DCLTR", () -> { clean = (clean + 1) % 3; }, () -> clean > 0));
    two.add(none);
    two.add(new touch.Soft("RNG −", () -> { range = max(0, range - 1); }));
    two.add(new touch.Soft("RNG +", () -> { range = min(RANGES.length - 1, range + 1); }));
    two.add(none);
    keys = {one, two};
}
bool key(int scr, int i) {
    var k = keys[scr][i];
    if (!k.there() || k.act == null) return false;
    k.act();
    pressed[scr] = i;
    pressT[scr] = t;
    return true;
}
fun step(double dt, systems.Readings r, double ground) {
    super.step(dt, r, topo ? ground : 0.0);
    now = r;
    if (timing) timer += dt;
    if (leanMax > 0) leanMax = max(leanMax, max(1.0, r.egt));
}` } } },
    { js: D + 'g120tp/g120tpDisplays.js', packs: ['touch', 'groundmap', 'spec', 'navaid', 'switches'], patch: [...colours, rose, ...map, wind, armed, push, corners, scale, scaled, hundreds, third,
      ['drawPFD(r) {\n    this._r = r; const s = this.pfd, { g, W } = s, st = this.sys.state; if (!this._begin(s, r.powered)) return;', 'drawPFD(g, r) {\n    const W = 640, st = this.sys.state; if (!r.powered) return;'],
      ['drawMFD(s, i, r) {\n    const { g, W, H } = s; if (!this._begin(s, r.powered)) return;', 'drawMFD(g, i, r) {\n    const W = 640, H = 892; if (!r.powered) return;'],
      ["this[this.page[i] === 'MAP' ? '_map' : this.page[i] === 'RAD' ? '_radio' : '_engine'](g, i, r);", "if (this.page[i] === 'MAP') this._map(g, i, r); else if (this.page[i] === 'RAD') this._radio(g, i, r); else this._engine(g, i, r);"],
      ['drawSTBY(r) {\n    const s = this.stby, { g, W, H } = s; if (!this._begin(s, r.powered)) return;', 'drawSTBY(g, r) {\n    const W = 288, H = 240; if (!r.powered) return;'],
      ['drawClock(r) { const s = this.clock, { g, W, H } = s; this._begin(s, 1);', 'drawClock(g, r) { const W = 128, H = 84;'], [/const h = this\.world\?\.timeOfDay[^,]*, m =/, 'const h = this.world.time, m ='],
      ['drawCompass(r) { const s = this.comp, { g, W, H } = s; this._begin(s, 1);', 'drawCompass(g, r) { const W = 192, H = 96;'],
      [/const \{ pitch, bank \} = this\.att/g, 'const pitch = this.attP, bank = this.attB'], [/this\.att\.pitch/g, 'this.attP'], [/this\.att\.bank/g, 'this.attB'], ['this.gs ?? 1', 'this.gs'],
      ["n1.from || n1.flag === 'FROM'", "n1.toFrom === 'FROM'"], ['if (c.some((p) => !(p[2] > 1))) continue;', 'if (!(c[0][2] > 1 && c[1][2] > 1 && c[2][2] > 1 && c[3][2] > 1)) continue;'],
      [', sky = g.createLinearGradient(0, Y(32), 0, Y(0)), gr = g.createLinearGradient(0, Y(0), 0, Y(-26));', ';'], [/    sky\.addColorStop[^\n]*\n[^\n]*\n/, '    this.field(g, R, Y(0), 32 * ppd, 26 * ppd);\n'],
      [/const al = this\.alerts\(r\)\.filter\(\(q\) => q\[1\] > 0\)\[0\]; if \(al\) \{/, 'const warn = this.alerts(r).filter((q) => q[1] > 0); if (warn.length) { const al = warn[0];'],
      ['this.ac && this.ac.canopy > 0.01', 'this.open > 0.01'], ['!st.fuel.pump && run', "!this.sys.flagged('fuel.pump') && run"], ['st.electrical.ext', "this.sys.flagged('electrical.ext')"], [/r\.reverse\b/g, 'r.reverserPos[0]'],
      [/r\.torque\b(?!\[)/g, 'r.torque[0]'], [/r\.np\b(?!\[)/g, 'r.np[0]'], ['r.tot || 0', 'r.itt[0]'], [/st\[k\]/g, 'st.radio(k)'], [/this\.radio\b/g, 'this.tuned']],
      hints: { 'q.c': 'bool', 'box.t': 'text', 'box.col': 'colour', 'band.col': 'colour', 'A.c': 'colour', 'val.b': 'text', 'val.col': 'colour', 'label.t': 'text', 'label.col': 'colour', 'tag.t': 'text', 'tag.col': 'colour', 'b.t': 'text', 'drawMFD.i': 'int', '_map.i': 'int', '_radio.i': 'int', '_engine.i': 'int', '_keys.scr': 'int' },
      classes: { G120TPDisplays: { skip: ['constructor', 'dirty', 'update', 'key', '_keys', '_begin', '_terrain', 'dispose'], fields: { sys: 'systems', fm: 'flight', world: 'world', range: 'int[]', page: 'text[]', tuned: 'int', t: 'num', timer: 'num', timing: 'bool', gMax: 'num', gMin: 'num', gs: 'num', attP: 'num', attB: 'num', mapS: 'groundmap', open: 'num' },
        own: { ...OWN, field: 'fun(web,num,num,num,num)', _keys: 'fun(web,int)' },
        code: HELP + `fun begin(systems.Systems s, outer.World w) {
    sys = s;
    fm = s.f;
    world = w;
    mapS = new groundmap.GroundMap();
    range = {2, 2};
    page = {"ENG", "MAP"};
    gMax = 1;
    gMin = 1;
    gs = 1;
}
fun step(double dt, systems.Readings r) {
    t += dt;
    if (timing) timer += dt;
    var q = fm.q;
    attP = mx.asin(mx.clamp(-2 * (q[1] * q[2] - q[3] * q[0]), -1, 1)) / DEG;
    attB = atan2(-2 * (q[0] * q[1] + q[3] * q[2]), 1 - 2 * (q[0] * q[0] + q[2] * q[2])) / DEG;
    if (!fm.onground) {
        gMax = max(gMax, r.gload);
        gMin = min(gMin, r.gload);
    }
    gs += (r.gload - gs) * min(1.0, dt * 8);
    double far = 0;
    for (i : 0..1) if (page[i] == "MAP") far = max(far, RANGES[range[i]]);
    if (r.avionics && far > 0) mapS.step(world, fm.pos, far * NM * 3.4);
}
// Sky and ground around the horizon at y; colours change up to so far above and below it.
fun field(web.Web g, double r, double y, double up, double down) {
    g.paint(0xFFA45014);
    g.area(-r, -r, 2 * r, max(0.0, y - up + r));
    g.shade(-r, y - up, 2 * r, up, 0xFFA45014, 0xFFD8934F, 24);
    g.shade(-r, y, 2 * r, down, 0xFF305A7B, 0xFF19384F, 24);
    g.paint(0xFF19384F);
    g.area(-r, y + down, 2 * r, max(0.0, r - y - down));
}
touch.Soft key(int scr, bool left, int k) {
    var st = sys.st;
    if (scr == 0 || scr == 3) {
        if (left) {
            if (k == 5) return new touch.Soft("G RST", () -> { gMax = fm.onground ? 1 : gs; gMin = gMax; });
            if (k == 6) return new touch.Soft(timing ? "STOP" : "TIMER", () -> { timing = !timing; }, () -> timing);
            if (k == 7) return new touch.Soft("T RST", () -> { timer = 0; });
            return null;
        }
        if (k == 5) return new touch.Soft("STD", () -> { sys.press("altimeter.std"); });
        if (k == 6) return new touch.Soft("HDG SYNC", () -> { sys.set("ap.hdgBug", navaid.wrap360(mx.round(sys.r.heading))); });
        if (k == 7) return new touch.Soft("ALT SYNC", () -> { sys.set("ap.altTarget", mx.round(sys.r.altitude / 100) * 100); });
        return null;
    }
    int i = scr - 1;
    String pg = page[i];
    if (left && k < 3) {
        String p = k == 0 ? "ENG" : k == 1 ? "MAP" : "RAD";
        return new touch.Soft(p, () -> { page[i] = p; }, () -> page[i] == p);
    }
    if (pg == "MAP") {
        if (left || k > 1) return null;
        int way = k == 1 ? -1 : 1;
        return new touch.Soft(k == 1 ? "RNG −" : "RNG +", () -> { range[i] = (int) mx.clamp(range[i] + way, 0, RANGES.length - 1); });
    }
    if (pg != "RAD") return null;
    String id = RADIOS[tuned].k;
    double fine = RADIOS[tuned].a2;
    if (left) {
        if (k < 3 || k > 6) return new touch.Soft("IDENT", () -> { sys.press("xpdr.ident"); });
        int n = k - 3;
        return new touch.Soft(RADIOS[n].k.toupper(), () -> { tuned = n; }, () -> tuned == n);
    }
    if (k == 0) return new touch.Soft("⇄", () -> { sys.press(id + ".swap"); });
    if (k == 1) return new touch.Soft("+1", () -> { sys.adjust(id + ".standby", 1); });
    if (k == 2) return new touch.Soft("−1", () -> { sys.adjust(id + ".standby", -1); });
    if (k == 3) return new touch.Soft("+", () -> { sys.adjust(id + ".standby", fine); });
    if (k == 4) return new touch.Soft("−", () -> { sys.adjust(id + ".standby", -fine); });
    if (k == 5) return new touch.Soft("XPDR", () -> { sys.set("xpdr.mode", switches.MODES[st.mode == switches.STANDBY ? switches.ON : st.mode == switches.ON ? switches.ALT : switches.STANDBY]); });
    if (k == 6) return new touch.Soft("VFR", () -> { sys.set("xpdr.code", "1200"); });
    return new touch.Soft("CRS", () -> { sys.set("nav1.obs", navaid.wrap360(st.nav1.obs + 10)); });
}
fun keys(web.Web g, int scr) {
    g.css(font0(19, 1));
    g.base(web.MIDDLE);
    for (side : 0..1) for (k : 0..7) {
        var q = key(scr, side == 0, k);
        if (q == null) cont;
        bool on = q.on();
        double w = max(44.0, g.measure(q.name) + 14);
        double x = side == 0 ? 2 : 638 - w;
        double y = ROW(k);
        g.paint(on ? (u32) 0xFF524A0F : web.rgba(16, 21, 25, 0.86));
        g.area(x, y - 15, w, 30);
        g.pen(on ? CYAN : (u32) 0xFF6A6155);
        g.width(1.5);
        g.box(x, y - 15, w, 30);
        g.paint(on ? (u32) 0xFFFFFADF : WHITE);
        g.side(web.CENTER);
        g.say(q.name, x + w / 2, y + 1);
    }
}` } } },
  ],
};
