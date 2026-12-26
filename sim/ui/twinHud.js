// HUD of the piston twin (Cessna 402C): the Cessna strip with an rpm bar per engine, manifold pressure and fuel flow.
import { FlightHud } from './hud.js';

const n0 = (x) => Math.round(+x || 0).toLocaleString('tr-TR');
export class TwinHud extends FlightHud {
  constructor(el) {
    super(el, { jet: false });
    const row = (i, c) => `<div class="hrow"><em>${i}</em><div class="bar wide"><i class="${c}"></i></div></div>`;
    el.querySelector('.t-eng .bars').innerHTML = row(1, 'h-rpm') + row(2, 'h-rpm2');
    el.querySelector('.t-eng .sub').className = 'sub h-twintxt';
    el.querySelector('.t-eng').insertAdjacentHTML('beforeend', '<span class="h-engtxt" hidden></span>'); // (the base class text)
  }

  update(r, x) {
    const E = r.rpmEach || [0, 0], q = this.q;
    super.update({ ...r, rpm: E[0] }, x);
    q['h-rpm2'].style.width = Math.max(0, Math.min(1.1, E[1] / 2700)) * 90 + '%';
    const t = `${n0(E[0])} / ${n0(E[1])} · MP ${(r.map || 0).toFixed(0)} · ${(r.fuelFlow || 0).toFixed(0)} gal/sa`;
    if (q['h-twintxt'].textContent !== t) q['h-twintxt'].textContent = t;
  }
}
