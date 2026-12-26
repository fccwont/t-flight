// Tiny stand-in for sim/systems/Systems.js (testing the aircraft/cockpit only). Same interface as the contract:
// state / set / toggle / adjust / press / readouts / update / reset, with fake moving values.
export class StubSystems {
  constructor(fm) {
    this.fm = fm;
    this.t = 0;
    this.state = {
      electrical: { battery: true, alternator: true, avionics: true },
      engine: { magnetos: 3, mixture: 0.85, throttle: 0.7, fuelPump: false },
      fuel: { selector: 'BOTH', shutoff: true },
      lights: { beacon: true, landing: false, taxi: false, nav: true, strobe: true, panel: 0.6 },
      pitotHeat: false,
      com1: { active: 122.8, standby: 121.5 }, com2: { active: 119.1, standby: 118.0 },
      nav1: { active: 110.3, standby: 113.9, obs: 275 }, nav2: { active: 114.1, standby: 108.0, obs: 90 },
      adf: { active: 362, standby: 1020, card: 0 },
      xpdr: { code: '1200', mode: 'ALT' },
      ap: { hdgBug: 300, altTarget: 4500, vsTarget: 500 },
      altimeter: { baro: 29.92 }, dg: { offset: 0 }, clock: { running: true },
    };
    this.ap = { on: false, lateral: 'ROL', vertical: 'VS', armed: [] };
    this.pressed = [];
  }
  _ref(path) {
    const k = path.split('.');
    let o = this.state;
    for (let i = 0; i < k.length - 1; i++) o = o[k[i]];
    return [o, k[k.length - 1]];
  }
  get(path) { const [o, k] = this._ref(path); return o[k]; }
  set(path, v) {
    const [o, k] = this._ref(path);
    o[k] = v;
    if (path === 'engine.throttle' && this.fm) this.fm.controls.throttle = v;
  }
  toggle(path) { const [o, k] = this._ref(path); o[k] = !o[k]; }
  adjust(path, d) { const [o, k] = this._ref(path); o[k] += d; }
  press(b) {
    this.pressed.push(b);
    const s = this.state;
    const swap = (r) => { const t = s[r].active; s[r].active = s[r].standby; s[r].standby = t; };
    if (b.endsWith('.swap')) swap(b.split('.')[0]);
    if (b === 'ap.AP') this.ap.on = !this.ap.on;
    if (b === 'ap.HDG') this.ap.lateral = this.ap.lateral === 'HDG' ? 'ROL' : 'HDG';
    if (b === 'ap.NAV') this.ap.lateral = 'NAV';
    if (b === 'ap.APR') this.ap.lateral = 'APR';
    if (b === 'ap.REV') this.ap.lateral = 'REV';
    if (b === 'ap.ALT') this.ap.vertical = this.ap.vertical === 'ALT' ? 'VS' : 'ALT';
    if (b === 'ap.UP') s.ap.vsTarget += 100;
    if (b === 'ap.DN') s.ap.vsTarget -= 100;
  }
  reset() {}
  update(dt) { this.t += dt; }
  readouts() {
    const t = this.t, s = this.state, fm = this.fm;
    const on = s.electrical.battery;
    const rpm = fm ? fm.rpm : 2300;
    const run = s.engine.magnetos > 0 && s.engine.mixture > 0.1 && rpm > 400;
    return {
      ias: 96 + 6 * Math.sin(t * 0.4), tas: 101, gs: 99, altitude: 3480 + 120 * Math.sin(t * 0.13), agl: 2600,
      vsi: 300 * Math.cos(t * 0.13), pitch: 3 + 2 * Math.sin(t * 0.5), bank: 14 * Math.sin(t * 0.3),
      heading: (300 + t * 3) % 360, track: 300, turnRate: 1.5 * Math.sin(t * 0.3), slip: 0.05 * Math.sin(t * 0.7), alpha: 4, gload: 1,
      stallWarning: false, rpm, map: 22, fuelFlow: run ? 9.2 : 0, egt: run ? 1350 : 200, cht: 340, oilTemp: run ? 185 : 70, oilPress: run ? 62 : 0,
      fuelLeft: 21, fuelRight: 19.5, volts: on ? (run ? 28.1 : 24.2) : 0, amps: run ? 4 : -6, suction: run ? 5.0 : 0,
      engineRunning: run, starterEngaged: s.engine.magnetos === 4,
      nav1: { freq: s.nav1.active, ident: 'IZM', valid: true, cdi: 0.4 * Math.sin(t * 0.2), toFrom: 'TO', isLoc: false, gs: 0.3 * Math.sin(t * 0.25), gsValid: true, dme: 12.4, radial: 95 },
      nav2: { freq: s.nav2.active, ident: '', valid: false, cdi: 0, toFrom: 'OFF', isLoc: false, gs: 0, gsValid: false, dme: null, radial: 0 },
      adf: { valid: true, bearing: 35 + 10 * Math.sin(t * 0.3) },
      gps: { id: 'LTBJ', dist: 12.2, brg: 270, ete: 7.4 },
      ap: { ...this.ap, altTarget: s.ap.altTarget, vsTarget: s.ap.vsTarget, display: '' },
      annunciators: { lowVolts: !run && on, oilPress: !run && on, lowFuelL: false, lowFuelR: false, vacuum: !run && on, pitotHeat: s.pitotHeat },
      markers: { outer: Math.sin(t) > 0.9, middle: false, inner: false },
    };
  }
}
