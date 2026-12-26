// Boeing 777F (777-200F freighter, Turkish Cargo TC-LJL by default) for the civil page: exterior
// assets/models/b77f.glb, the FlightGear 777-200F by Franck VMD (GPL-2.0, github.com/franck-vmd/Boeing-777-Flightgear)
// converted by tools/gltf/pack_b77f.mjs. Same FG animation records / driver as the 777-9 (B779Aircraft: gear, bogies,
// steering, flaps, slats, flaperons, spoilers, reversers, GE90 fans) minus the folding wingtips, plus the main-deck
// cargo door (FG "C30", left side aft of the wing, hinged at the top, opens 70 deg up in ~25 s; U key, on the ground,
// engines may run but the aircraft must be stopped). Flight deck: the FG 777X deck (b779_pit.glb), which FlightGear
// places 7.05 m further aft in the 777-200 nose (flightdeck-200-F.xml x -21.75 vs flightdeck-X9.xml x -28.8).
// Liveries (sim/aircraft/liveries.js 'b77f'): Turkish Cargo baked in, FedEx, DHL, Emirates SkyCargo, Boeing house.
import * as THREE from 'three';
import { B779Aircraft } from '../b779/B779Aircraft.js';

const MODEL_URL = new URL('../../../assets/models/b77f.glb', import.meta.url).href;
export const B77FCREDITS = '3D model (GPL-2.0): Boeing 777-200F — Franck VMD, FlightGear Boeing 777 family, https://github.com/franck-vmd/Boeing-777-Flightgear (Turkish Cargo repaint included)';
const DOOR_TIME = 25; // s, main-deck cargo door full travel
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));

export class B77FAircraft extends B779Aircraft {
  get kind() { return 'b77f'; }
  get label() { return 'Boeing 777F'; }
  get pitDx() { return 7.05; }
  // FG frame (x aft, y right, z up): GE90 exhaust, wingtip nav / strobes (fixed 64.8 m wing), tail cone, beacons,
  // wing-root landing lights, nose-gear taxi light
  get nozzle() { return [4.6, 9.89, -2.89]; }
  get lightPos() {
    return {
      nav: [16.0, -32.35, 1.62], strobe: [16.6, -32.4, 1.65], tail: [39.0, 0, 1.3], strobeT: [39.1, 0, 1.0],
      beaconT: [4.0, 0, 3.5], beaconB: [3.0, 0, -3.6], land: [-3.2, -3.75, -1.45], landSpot: [-3.4, 0, -1.5],
      taxi: [-19.55, 0, -3.2], taxiSpot: [-19.65, 0, -3.2],
    };
  }

  constructor(opts = {}) {
    super({ modelUrl: MODEL_URL, ...opts });
    this.door = 0; // main-deck cargo door 0 closed .. 1 open
    this.doorCmd = 0;
    this.tip = this.tipCmd = 1; // no folding wingtips (keeps the 777X deck's wingtip logic quiet)
  }

  _buildLights() {
    super._buildLights();
    this._buildHold();
  }

  // main-deck hold behind the cargo door (the FG cabin / roller-floor meshes are left out): a dark lined tube
  // (inside faces) + the deck floor, only ever seen through the open door
  _buildHold() {
    const wall = new THREE.MeshStandardMaterial({ color: 0x4a4d50, roughness: 0.9, side: THREE.BackSide });
    const floor = new THREE.MeshStandardMaterial({ color: 0x2b2c2e, roughness: 0.8 });
    this.world?.setupMaterial?.(wall); this.world?.setupMaterial?.(floor);
    const g = new THREE.CylinderGeometry(2.95, 2.95, 6.2, 20, 1, true).rotateX(Math.PI / 2);
    const tube = new THREE.Mesh(g, wall);
    tube.position.copy(this.F(15.9, 0, -0.2));
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 6.2).rotateX(-Math.PI / 2), floor);
    deck.position.copy(this.F(15.9, 0, -0.62));
    deck.receiveShadow = true;
    this.hold = new THREE.Group();
    this.hold.add(tube, deck);
    this.root.add(this.hold);
  }

  _wingtips(dt) {
    this.tip = this.tipCmd = 1;
    const fm = this.fm;
    // the door closes by itself if the aircraft starts rolling fast (it must be closed for take-off)
    const gs = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0) * 1.943844;
    if (!(fm?.onGround ?? true) || gs > 30) this.doorCmd = 0;
    this.door = dt ? approach(this.door, this.doorCmd, dt / DOOR_TIME) : this.doorCmd;
  }

  _props(dt, fm, r) {
    const P = super._props(dt, fm, r);
    const d = this.door;
    P['sim/multiplay/generic/float[52]'] = d * d * (3 - 2 * d); // eased; FG factor 70 deg
    return P;
  }

  // U key (main.js toggleCargoDoor): main-deck cargo door
  toggleCargoDoor() {
    const fm = this.fm;
    if (!(fm?.onGround ?? true)) return 'Ana güverte kargo kapısı yalnızca yerde açılır';
    const gs = Math.hypot(fm?.vel?.[0] || 0, fm?.vel?.[2] || 0) * 1.943844;
    if (this.doorCmd < 1 && gs > 2) return 'Kargo kapısı için uçak durmalı';
    this.doorCmd = this.doorCmd >= 1 ? 0 : 1;
    return this.doorCmd ? 'Ana güverte kargo kapısı AÇILIYOR' : 'Ana güverte kargo kapısı KAPANIYOR';
  }

  resetDamage() {
    super.resetDamage();
    this.tip = this.tipCmd = 1;
    this.door = this.doorCmd = 0;
  }
}
