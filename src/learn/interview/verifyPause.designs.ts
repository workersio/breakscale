import { PRESETS } from '../../sim/presets';
import type { FaultEvent, Topology } from '../../sim/types';

/* ------------------------------------------------------------------ *
 * "The pause that lies": the checkout design, and a provider that freezes.
 *
 * The Checkout API gives Payments 300 ms, then tries again (twice more).
 * A paused Payments keeps every call it was given and does none of the work,
 * so the API's first try is only frozen, not failed. When Payments carries on
 * it finishes the first try and the retry too, and the card is charged twice.
 * ------------------------------------------------------------------ */

/** The part that freezes: Payments. */
export const PAUSED = 'pay';
/** How long each pause lasts. Longer than the API's 300 ms wait. */
export const PAUSE_MS = 1000;
/** Time between the start of one pause and the next. */
export const PAUSE_EVERY_MS = 3000;
/** When the first pause starts, after the button, so the first second is clean. */
export const PAUSE_AT_MS = 1000;
/** How many pauses are scheduled, enough to outlast any lesson. */
const PAUSES = 20;

/** The checkout design: Shop, Checkout API, Payments, Orders DB. */
export function startDesign(): Topology {
  const p = PRESETS.find((x) => x.id === 'checkout');
  if (!p) throw new Error('no checkout preset');
  return structuredClone(p.topology);
}

/** Step 2: Payments freezes now and then, as a collector or a busy host would make it. */
export function withPauses(t: Topology): Topology {
  const faults: FaultEvent[] = Array.from({ length: PAUSES }, (_, i) => ({
    atMs: PAUSE_AT_MS + i * PAUSE_EVERY_MS,
    action: 'inject',
    nodeId: PAUSED,
    kind: 'pause',
    opts: { pauseMs: PAUSE_MS },
  }));
  return { ...t, faults };
}
