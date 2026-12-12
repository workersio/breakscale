/**
 * The glance line: a node's name and primary value, counter-scaled so they
 * stay readable when the canvas is zoomed out past DETAIL_ZOOM.
 *
 * Auto-fit on a phone lands between 0.38 and 0.7, and a wide example on a
 * laptop between 0.5 and 0.7, where the full card drops its numbers and the
 * name renders at 5 or 6 screen px. The reader then sees boxes, not a
 * system under load. Below DETAIL_ZOOM the card instead draws two lines
 * sized in SCREEN px: the name at 11 and the value at 12, so "99% busy"
 * reads at any fitted zoom. It was touch only, back when a laptop never
 * fitted below 0.7.
 *
 * Pure arithmetic, kept out of Canvas.tsx so it can be tested without
 * mounting the canvas.
 */

import { DETAIL_ZOOM, FIT_MIN_NARROW } from './fit';

/** Screen px of the three pieces of the glance line. */
export const GLANCE_NAME_PX = 11;
export const GLANCE_VALUE_PX = 12;
export const GLANCE_CAP_PX = 11;

/** The card's world height above its meter, which the two lines share. */
const TOP = 8;
const METER_Y = 80;

/**
 * World px per screen px for the glance line, or 0 for no glance line.
 *
 * Clamped at the phone fit floor: further out than that the two lines no
 * longer fit above the meter, so they shrink with the zoom like everything
 * else. Quantised up to 0.05 so a pinch re-renders the cards at a few dozen
 * steps rather than on every frame.
 */
export function glanceScale(k: number): number {
  if (!(k > 0) || k >= DETAIL_ZOOM) return 0;
  const s = 1 / Math.max(k, FIT_MIN_NARROW);
  // Rounded UP: a line asked to be 11 screen px must never land at 10.9.
  return Math.ceil(s * 20 - 1e-9) / 20;
}

export interface GlanceLayout {
  /** Font sizes in world px. */
  nameSize: number;
  valueSize: number;
  capSize: number;
  /** The name's central baseline, matching .cv-node-name. */
  nameY: number;
  /** The value's alphabetic baseline. */
  valueY: number;
  /** The gap between value and caption, in world px. */
  capGap: number;
}

export function glanceLayout(s: number): GlanceLayout {
  const nameSize = GLANCE_NAME_PX * s;
  const valueSize = GLANCE_VALUE_PX * s;
  return {
    nameSize,
    valueSize,
    capSize: GLANCE_CAP_PX * s,
    nameY: TOP + nameSize * 0.6,
    // Under the name's 1.2 line box, then one ascent of the mono figures.
    valueY: Math.min(
      TOP + nameSize * 1.2 + valueSize * 0.9,
      METER_Y - valueSize * 0.25,
    ),
    capGap: 4 * s,
  };
}

/** The smallest tap target a finger can hit reliably, in screen px. */
export const MIN_TAP_PX = 44;

/**
 * World px to add above and below a card so its tap target is at least
 * MIN_TAP_PX on screen. `s` is glanceScale's world px per screen px; zero
 * when the card is already tall enough.
 */
export function nodeHitPad(s: number, nodeH = 88): number {
  if (!(s > 0)) return 0;
  return Math.max(0, (MIN_TAP_PX * s - nodeH) / 2);
}
