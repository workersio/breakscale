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
 * "Saved, then gone": one design, and one restart of the store.
 *
 * Shop -> Orders DB, the two parts the "Saved, then gone" challenge cares
 * about, without the API and Payments, which this lesson does not need.
 *
 *   Orders DB: 8 slots / 10 ms    about 800 writes a second, for 100 asked
 *   flushEveryMs 1000             answers "saved" at once, disk up to 1 s later
 *   restart: Orders DB is down for `DOWN_MS`, losing what was not on disk yet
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

/** How long a write may wait for disk once the store has said "saved". */
export const FLUSH_MS = 1000;

const ORDERS: Partial<NodeConfig> = {
  capacity: 8,
  serviceMs: 10,
  serviceCv: 0.5,
  queueLimit: 64,
  readFraction: 0,
  lockMs: 0,
  flushEveryMs: FLUSH_MS,
};

/** The store's id, and how long a restart keeps it down. */
export const STORE = 'orders';
export const DOWN_MS = 2000;
/** One restart every 4 s from 2 s, so every few seconds of a run holds one. */
export const FIRST_RESTART_MS = 2000;
export const RESTART_EVERY_MS = 4000;
/** Restarts for ten minutes, so no step waits long for one. */
const RESTARTS = 150;

/** The design before any step: a shop and an Orders DB that answers before its disk. */
export function startDesign(): Topology {
  return layoutTopology({
    nodes: [
      node('client', 'client', 'Shop', SHOP),
      node(STORE, 'db', 'Orders DB', ORDERS),
    ],
    edges: [edge('client', STORE)],
  });
}

/** Step 2's button: Orders DB restarts, again and again. */
export function withRestarts(t: Topology): Topology {
  const faults: FaultEvent[] = Array.from({ length: RESTARTS }, (_, i) => ({
    atMs: FIRST_RESTART_MS + i * RESTART_EVERY_MS,
    action: 'inject',
    nodeId: STORE,
    kind: 'restart',
    opts: { downMs: DOWN_MS },
  }));
  return { ...t, faults };
}

/** Step 3's button: the same restarts, with each write on disk before the answer. */
export function withFlushFirst(t: Topology): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === STORE ? { ...n, config: { ...n.config, flushEveryMs: 0 } } : n,
    ),
  };
}

/** Step 4: the search brings its own faults, so the run on the canvas is quiet. */
export function withoutFaults(t: Topology): Topology {
  const { faults: _faults, ...rest } = t;
  return rest;
}
