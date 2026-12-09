import { PRESETS } from '../../sim/presets';
import type { NodeConfig, Topology } from '../../sim/types';

/* ------------------------------------------------------------------ *
 * "Charged twice": the checkout design, and the one change per step.
 *
 * The Checkout API gives Payments 300 ms, then tries again (twice more).
 * Payments charges a card for every call that finishes its work, including
 * a call the API has already given up on. At 1x nothing is that slow, so
 * nobody pays twice. A slower provider pushes the slow tail of its calls
 * past 300 ms, and the retry charges the card a second time.
 * ------------------------------------------------------------------ */

/** The checkout design: Shop, Checkout API, Payments, Orders DB. */
export function startDesign(): Topology {
  const p = PRESETS.find((x) => x.id === 'checkout');
  if (!p) throw new Error('no checkout preset');
  return structuredClone(p.topology);
}

/** A slow payment provider: more time per charge, more room so it is slow, not full. */
export const SLOW_PROVIDER: Partial<NodeConfig> = { serviceMs: 150, capacity: 24 };

/** Idempotency keys at Payments: a retry of the same order is not charged again. */
export const KEYS: Partial<NodeConfig> = { idempotencyKeys: 1 };
