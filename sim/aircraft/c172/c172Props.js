// FlightGear property tree stand-in for the imported c172p cabin (assets/models/c172_pit.glb, tools/gltf/ac2glb.mjs).
// The FG animation records name c172p / FGData properties ("instrumentation/altimeter/indicated-altitude-ft",
// "controls/switches/magnetos", "sim/model/c172p/cockpit/yoke-elevator", ...); this getter answers them from our
// C172 sim: Systems readouts r, Systems state st, flight model fm, plus a few cockpit-side animation states
// (parking lever travel, primer / carb heat knobs) kept in `anim`. Unknown properties read 0 (an unset FG property),
// "serviceable" reads 1.
import { norm } from '../concorde/fgProps.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const XPDR_KNOB = { OFF: 0, SBY: 1, ON: 4, ALT: 5 }; // KT76A knob detents in the c172p model (2 = TST)

export class C172Props {
  constructor({ sys, fm, world, anim }) {
    Object.assign(this, { sys, fm, world, anim });
    this.r = null;
    this.t = 0;
    this.cache = new Map();
    this.table = this._build();
    this.get = (p) => {
      const k = norm(p);
      let f = this.cache.get(k);
      if (!f) {
        f = this._find(k);
        this.cache.set(k, f);
      }
      return f();
    };
  }

  update(r, dt) { this.r = r; this.t += dt; }

  _find(p) {
    for (const [re, fn] of this.table) { const m = p.match(re); if (m) return () => fn(m); }
    const d = /serviceable$/.test(p) ? 1 : 0;
    return () => d;
  }

  _build() {
    const T = [];
    const add = (re, fn) => T.push([new RegExp('^' + re.replace(/\[n\]/g, '(?:\\[(\\d+)\\])?') + '$'), fn]);
    const R = () => this.r || {};
    const st = () => this.sys.state;
    const fm = () => this.fm;
    const c = () => this.fm.controls || {};
    const A = () => this.anim;
    const av = () => +!!(this.sys.avionicsPowered ?? st().electrical.avionics);
    const pw = () => +!!(this.sys.powered ?? st().electrical.battery);
    const radio = (kind, m) => st()[(kind === 'comm' ? 'com' : 'nav') + (+(m[1] ?? 0) + 1)] || {};
    const navR = (m) => (+(m[1] ?? 0) === 1 ? R().nav2 : R().nav1) || {};
    // ---- air data / gyros
    add('fdm/jsbsim/velocities/vias-kts', () => R().ias || 0);
    add('instrumentation/airspeed-indicator/indicated-speed-kt', () => R().ias || 0);
    add('instrumentation/attitude-indicator/indicated-pitch-deg', () => R().pitch || 0);
    add('instrumentation/attitude-indicator/indicated-roll-deg', () => R().bank || 0);
    add('instrumentation/altimeter/indicated-altitude-ft', () => R().altitude || 0);
    add('instrumentation/altimeter/setting-inhg', () => st().altimeter.baro);
    add('instrumentation/vertical-speed-indicator/indicated-speed-fpm(-final)?', () => R().vsi || 0);
    add('instrumentation/turn-indicator/indicated-turn-rate', () => clamp((R().turnRate || 0) / 3, -1.6, 1.6));
    add('instrumentation/slip-skid-ball/indicated-slip-skid', () => clamp(-(R().slip || 0) * 4.5, -1, 1) * 1.6);
    add('systems/electrical/outputs/turn-coordinator', () => (R().tcFlag ? 0 : 28));
    add('instrumentation/heading-indicator/indicated-heading-deg', () => R().heading || 0);
    add('instrumentation/heading-indicator/align-deg', () => st().dg.offset || 0);
    add('autopilot/settings/heading-bug-deg', () => st().ap.hdgBug || 0);
    add('instrumentation/magnetic-compass/indicated-heading-deg(-final)?', () => R().compass ?? R().heading ?? 0);
    add('instrumentation/magnetic-compass/roll-deg', () => clamp((R().trueBank || 0) * 0.15, -25, 25));
    add('instrumentation/magnetic-compass/pitch-deg', () => clamp((R().truePitch || 0) * 0.2, -9, 9));
    add('environment/temperature-degc', () => R().oat ?? 15);
    // ---- engine / fuel / electrical
    add('engines/engine[n]/rpm', () => R().rpm || 0);
    add('engines/active-engine/egt-norm', () => clamp(((R().egt || 0) - 1000) / 700, 0, 1));
    add('engines/engine[n]/egt-bug-norm', () => 0.55);
    add('engines/active-engine/indicated-oil-pressure-psi', () => R().oilPress || 0);
    add('engines/active-engine/indicated-oil-final-temperature-degf', () => R().oilTemp || 0);
    // (norm() drops "[0]": tank[0] arrives as "tank")
    add('consumables/fuel/tank/indicated-level-gal_us', () => R().fuelLeft || 0);
    add('consumables/fuel/tank\\[1\\]/indicated-level-gal_us', () => R().fuelRight || 0);
    add('consumables/fuel/tank[n]/selected', (m) => {
      const s = st().fuel;
      if (!s.shutoff) return 0;
      const i = +(m[1] ?? 0) % 2; // 0 left, 1 right (2 / 3: the bush-kit tanks, same selector)
      return +(s.selector === 'BOTH' || (i === 0 ? s.selector === 'LEFT' : s.selector === 'RIGHT'));
    });
    add('systems/vacuum/suction-inhg', () => R().suction || 0);
    add('systems/electrical/amps', () => clamp(R().amps || 0, -60, 60));
    add('instrumentation/low-voltage-led', () => +!!R().annunciators?.lowVolts);
    add('instrumentation/hobbs-meter/digits(\\d)', (m) => {
      const h = 1342.7 + this.t / 3600; // tenths drum = digits0
      return Math.floor(h * 10 / Math.pow(10, +m[1])) % 10;
    });
    add('sim/model/c172p/local-time-seconds', () => {
      const t = this.world?.env?.time;
      const hrs = t != null ? ((t % 24) + 24) % 24 : (Date.now() / 3600000) % 24;
      return hrs * 3600;
    });
    add('sim/time/elapsed-sec', () => this.t);
    // ---- switches / controls (what the c172p pick animations move)
    add('controls/switches/master-bat', () => +!!st().electrical.battery);
    add('controls/switches/master-alt', () => +!!st().electrical.alternator);
    add('controls/switches/master-avionics', () => +!!st().electrical.avionics);
    add('controls/switches/magnetos', () => Math.min(3, st().engine.magnetos));
    add('controls/switches/starter', () => +(st().engine.magnetos === 4));
    add('controls/lighting/beacon', () => +!!st().lights.beacon);
    add('controls/lighting/nav-lights', () => +!!st().lights.nav);
    add('controls/lighting/strobe', () => +!!st().lights.strobe);
    add('controls/lighting/taxi-light', () => +!!st().lights.taxi);
    add('controls/lighting/landing-lights', () => +!!st().lights.landing);
    add('controls/anti-ice/pitot-heat', () => +!!st().pitotHeat);
    add('controls/lighting/(instruments|radio)-norm', () => st().lights.panel || 0);
    add('controls/circuit-breakers/.*', () => 1);
    add('controls/engines/current-engine/throttle', () => c().throttle ?? st().engine.throttle);
    add('controls/engines/engine[n]/throttle', () => c().throttle ?? st().engine.throttle);
    add('controls/engines/current-engine/mixture', () => st().engine.mixture);
    add('sim/model/c172p/cockpit/carb-heat-animation', () => A().carb || 0);
    add('sim/model/c172p/cockpit/primer-lever-animation', () => A().primer || 0);
    add('sim/model/c172p/cockpit/parking-lever', () => A().parking || 0);
    add('controls/flight/elevator-trim', () => clamp(c().trim || 0, -1, 1));
    add('sim/model/c172p/cockpit/flaps-lever', () => clamp(c().flaps || 0, 0, 1));
    add('surface-positions/flap-pos-norm', () => clamp(fm().flap ?? c().flaps ?? 0, 0, 1));
    // yokes / pedals / surfaces follow the (assisted) control positions. Ours: pitch > 0 = pull, roll > 0 = right,
    // yaw > 0 = right pedal. FG: elevator > 0 = push (nose down), pedals-rudder > 0 = left pedal forward.
    add('sim/model/c172p/cockpit/yoke-elevator', () => -clamp(A().pitch || 0, -1, 1));
    add('sim/model/c172p/cockpit/yoke-elevator-norm', () => -clamp(A().pitch || 0, -1, 1));
    add('sim/model/c172p/cockpit/yoke-aileron', () => clamp(A().roll || 0, -1, 1));
    add('sim/model/c172p/cockpit/yoke-aileron-abs', () => Math.abs(clamp(A().roll || 0, -1, 1)));
    add('sim/model/c172p/cockpit/pedals-rudder', () => -clamp(A().yaw || 0, -1, 1));
    add('controls/gear/brake-(left|right)', () => clamp(c().brake || 0, 0, 1));
    add('surface-positions/left-aileron-pos-norm', () => clamp(A().roll || 0, -1, 1));
    add('surface-positions/right-aileron-pos-norm', () => -clamp(A().roll || 0, -1, 1));
    add('surface-positions/elevator-pos-norm', () => -clamp(A().pitch || 0, -1, 1));
    add('surface-positions/rudder-pos-norm', () => clamp(A().yaw || 0, -1, 1));
    // ---- radios (KX165 x2, KR87 ADF, KT76A, KI266 DME)
    add('sim/model/c172p/lighting/comm(\\d)-power', () => av());
    add('instrumentation/comm[n]/frequencies/selected-mhz', (m) => radio('comm', m).active || 0);
    add('instrumentation/comm[n]/frequencies/standby-mhz', (m) => radio('comm', m).standby || 0);
    add('instrumentation/nav[n]/frequencies/selected-mhz', (m) => radio('nav', m).active || 0);
    add('instrumentation/nav[n]/frequencies/standby-mhz', (m) => radio('nav', m).standby || 0);
    add('instrumentation/nav[n]/radials/selected-deg', (m) => radio('nav', m).obs || 0);
    add('instrumentation/nav[n]/in-range', (m) => +!!navR(m).valid);
    add('instrumentation/nav[n]/gs-in-range', (m) => +!!navR(m).gsValid);
    add('instrumentation/nav[n]/to-flag', (m) => +(navR(m).valid && navR(m).toFrom === 'TO'));
    add('instrumentation/nav[n]/from-flag', (m) => +(navR(m).valid && navR(m).toFrom === 'FROM'));
    add('instrumentation/nav[n]/filtered-cdiNAV\\d-deflection', (m) => (navR(m).valid ? clamp(navR(m).cdi || 0, -1, 1) * 10 : 0));
    add('instrumentation/nav[n]/filtered-gsNAV\\d-deflection', (m) => (navR(m).gsValid ? clamp(navR(m).gs || 0, -1, 1) : 0));
    add('instrumentation/adf[n]/rotation-deg', () => st().adf.card || 0);
    add('instrumentation/adf[n]/indicated-bearing-deg', () => (R().adf?.valid ? R().adf.bearing : 90));
    add('instrumentation/adf[n]/operable', () => av());
    add('instrumentation/adf[n]/adf-btn', () => 1);
    add('instrumentation/adf[n]/frequencies/selected-khz', () => st().adf.active || 0);
    add('instrumentation/adf[n]/right-display', () => st().adf.standby || 0);
    add('instrumentation/transponder/inputs/digit[n]', (m) => +(String(st().xpdr.code).padStart(4, '0')[3 - +(m[1] ?? 0)] || 0));
    add('instrumentation/transponder/inputs/knob-mode', () => XPDR_KNOB[st().xpdr.mode] ?? 0);
    add('instrumentation/transponder/inputs/ident-btn', () => +!!R().xpdr?.ident);
    add('sim/model/c172p/lighting/dme-power', () => av());
    add('instrumentation/dme[n]/in-range', () => +(R().nav1?.dme != null));
    add('instrumentation/dme[n]/miles-display', () => (R().nav1?.dme != null ? Math.min(199.9, R().nav1.dme) : 0));
    add('instrumentation/dme[n]/min-kts-display', () => (R().nav1?.dme != null ? Math.round(R().gs || 0) : 0));
    // ---- static configuration (no bush kit / floats / damage; doors and windows closed; yokes shown)
    add('sim/model/variant', () => 0);
    add('sim/model/c172p/fairing\\d', () => 1); // 172SP wheel speed fairings
    add('fdm/jsbsim/fcs/steer-pos-deg', () => clamp(A().yaw || 0, -1, 1) * 10); // nose wheel follows the pedals
    add('sim/model/hide-yoke', () => 0);
    add('sim/model/hide-yoke-alpha', () => 1);
    add('sim/model/c172p/digitalclock-visible', () => 0);
    add('sim/model/c172p/lighting/trans', () => 1);
    add('sim/model/c172p/garmin196-visible', () => 0);
    add('fdm/jsbsim/fuel/tank', () => 0);
    return T;
  }
}
