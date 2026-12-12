import { defaultConfig } from '../../sim/presets';
import type {
  FaultEvent,
  NodeConfig,
  NodeKind,
  SimEdge,
  SimNode,
  Topology,
} from '../../sim/types';
import { layoutTopology } from './layout';

/* ------------------------------------------------------------------ *
 * "Lost on the way back": one design, and one fault on the cable home.
 *
 * Shop -> Checkout API -> Payments, the same three parts as the checkout
 * preset and the "Lost on the way back" challenge, without the orders
 * database, which this lesson does not need.
 *
 *   Payments: 12 slots / 40 ms    about 300 charges a second, for 100 asked
 *   the API waits 300 ms, tries up to 2 more times
 *   the cable api->pay drops every answer for `CUT_MS`, every `CUT_EVERY_MS`
 *
 * The cut never stops a request getting there, so Payments charges the card
 * and the answer is lost. The API hears nothing, so it tries again.
 * ------------------------------------------------------------------ */

function node(
  id: string,
  kind: NodeKind,
  label: string,
  overrides: Partial<NodeConfig> = {},
): SimNode {
  return {
    id,
    kind,
    label,
    x: 0,
    y: 0,
    config: { ...defaultConfig(kind), ...overrides },
  };
}

function edge(from: string, to: string): SimEdge {
  return { id: `${from}->${to}`, from, to, weight: 1 };
}

const SHOP: Partial<NodeConfig> = { rps: 100, traffic: 'steady', timeoutMs: 2000 };
const API: Partial<NodeConfig> = {
  capacity: 64,
  serviceMs: 5,
  serviceCv: 0.4,
  queueLimit: 128,
  timeoutMs: 300,
  retries: 2,
};
const PAYMENTS: Partial<NodeConfig> = {
  capacity: 12,
  serviceMs: 40,
  serviceCv: 0.5,
  queueLimit: 64,
  chargeable: 1,
};

/** The cable the answers come back on, and how long it drops them. */
export const BACK_EDGE = 'api->pay';
export const CUT_MS = 800;
/** One cut every 2.5 s from 1 s, so every few seconds of a run holds one. */
export const CUT_EVERY_MS = 2500;
export const FIRST_CUT_MS = 1000;
/** Cuts for ten minutes, so no step waits long for one. */
const CUTS = 240;

/** The design before any step: a shop, a checkout API and Payments, all healthy. */
export function startDesign(): Topology {
  return layoutTopology({
    nodes: [
      node('client', 'client', 'Shop', SHOP),
      node('api', 'service', 'Checkout API', API),
      node('pay', 'service', 'Payments', PAYMENTS),
    ],
    edges: [edge('client', 'api'), edge(...(['api', 'pay'] as const))],
  });
}

/** Step 2's button: the answers from Payments are dropped for a moment, again and again. */
export function withLostAnswers(t: Topology): Topology {
  const faults: FaultEvent[] = Array.from({ length: CUTS }, (_, i) => {
    const atMs = FIRST_CUT_MS + i * CUT_EVERY_MS;
    return [
      { atMs, action: 'cut-replies', edgeId: BACK_EDGE } as const,
      { atMs: atMs + CUT_MS, action: 'restore-replies', edgeId: BACK_EDGE } as const,
    ];
  }).flat();
  return { ...t, faults };
}

/** Step 4: the search brings its own faults, so the run on the canvas is quiet. */
export function withoutFaults(t: Topology): Topology {
  const { faults: _faults, ...rest } = t;
  return rest;
}

/** The two places a key can sit. */
export function withKeysAt(t: Topology, id: 'api' | 'pay'): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === id ? { ...n, config: { ...n.config, idempotencyKeys: 1 } } : n,
    ),
  };
}
