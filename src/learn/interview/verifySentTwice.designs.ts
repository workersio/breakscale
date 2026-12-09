import { PRESETS } from '../../sim/presets';
import type { FaultEvent, Topology } from '../../sim/types';

/* ------------------------------------------------------------------ *
 * "Sent twice": the checkout design with no timeout and no retry anywhere.
 *
 * Nothing in it can repeat a request, so any repeat comes from the network.
 * Step 2 makes the link from the API to Payments deliver some requests
 * twice, and step 3 turns on idempotency keys at Payments.
 * ------------------------------------------------------------------ */

/** The link the network repeats on. */
export const DUP_EDGE = 'api->pay';
/** The share of requests the link delivers twice, as the Sent twice challenge does. */
export const DUP_RATE = 0.05;
/** When the repeats start, after the button, so the first seconds are clean. */
export const DUP_AT_MS = 1000;

/** Shop, Checkout API, Payments and Orders DB, with no timeout and no retry. */
export function startDesign(): Topology {
  const p = PRESETS.find((x) => x.id === 'checkout');
  if (!p) throw new Error('no checkout preset');
  const t = structuredClone(p.topology);
  return {
    nodes: t.nodes.map((n) =>
      n.kind === 'client' || n.id === 'api'
        ? { ...n, config: { ...n.config, timeoutMs: 0, retries: 0 } }
        : n,
    ),
    edges: t.edges,
  };
}

/** Step 2: the link from the API to Payments starts delivering some requests twice. */
export function withDuplicates(t: Topology): Topology {
  const dup: FaultEvent = {
    atMs: DUP_AT_MS,
    action: 'duplicate',
    edgeId: DUP_EDGE,
    rate: DUP_RATE,
  };
  return { ...t, faults: [dup] };
}
