// The whole office of the F-117A: panels (f117_front, f117_wings, f117_side), tub, glareshield, head-up display and canopy frame
// (f117_tub) and the borrowed real parts: ACES II seat, stick, throttles, pedals.
import { write } from './kit.mjs';
import { front } from './f117_front.mjs';
import { wings } from './f117_wings.mjs';
import { side } from './f117_side.mjs';
import { tub, canopy, borrowed } from './f117_tub.mjs';

export const LIFT = [[0, 6], [8, 20], [23, 50], [43, 78], [80, 106], [130, 138], [255, 255]]; // matt paint: panels at about 4 per cent
export async function pit(doc, { sharp, only = false, part = 'all' } = {}) {
  const F = front(), w = wings(F); F.wl = w.L; F.wr = w.R; const S = side(); await tub(doc, F, S, sharp); canopy(S.K);
  if (part !== 'side') await write(doc, F.K, sharp, { name: 'f117_front', inst: 'f117', lift: LIFT });
  if (part !== 'front') await write(doc, S.K, sharp, { name: 'f117_side', inst: 'f117', lift: LIFT, bg: '#2a2d2f' });
  if (!only) await borrowed(doc, sharp);
}
