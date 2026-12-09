import { PRESETS } from '../../sim/presets';
import type { FaultEvent, NodeConfig, Topology } from '../../sim/types';

/* ------------------------------------------------------------------ *
 * "Find the break": the checkout design with idempotency keys at the
 * Checkout API, and the one change per step.
 *
 * The keys sit on the wrong part. The API gives each order one key and
 * remembers it, so its own retries do nothing twice. But Payments does not
 * honour keys, so a copy of a call that is delivered twice on the way to
 * Payments is charged twice. A calm run never delivers a copy twice, so the
 * design looks healthy until the search tries it.
 * ------------------------------------------------------------------ */

/** The part that holds the keys at the start, and the part that must. */
export const WRONG_PART = 'api';
export const RIGHT_PART = 'pay';

/** Idempotency keys on a part: a repeat of the same order is not worked twice. */
export const KEYS: Partial<NodeConfig> = { idempotencyKeys: 1 };

/** The checkout design, with keys at the Checkout API and nowhere else. */
export function startDesign(): Topology {
  const p = PRESETS.find((x) => x.id === 'checkout');
  if (!p) throw new Error('no checkout preset');
  const t = structuredClone(p.topology);
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === WRONG_PART ? { ...n, config: { ...n.config, ...KEYS } } : n,
    ),
  };
}

/** The cable the search found: Checkout API to Payments. */
export const CABLE = 'api->pay';
/** The share of calls the search delivered twice. */
export const COPY_RATE = 0.01;
/** When the replay starts delivering copies, so the first copy comes at once. */
export const REPLAY_AT_MS = 100;

/** The break the search found, played again on the canvas from the start of the run. */
export function withDuplicates(t: Topology): Topology {
  const faults: FaultEvent[] = [
    { atMs: REPLAY_AT_MS, action: 'duplicate', edgeId: CABLE, rate: COPY_RATE },
  ];
  return { ...t, faults };
}
