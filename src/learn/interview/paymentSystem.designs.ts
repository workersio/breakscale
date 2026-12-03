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
 * The payment system, one design per step, each built from the one before.
 *
 * The arithmetic, so the lesson is not an accident:
 *   checkout: 32 slots / 5 ms        far more than it is asked for
 *   psp:      64 slots / 40 ms       about 1,600 a second when healthy,
 *             six times slower       about 266 a second, still above the
 *                                    150 a second the customers send
 *   a timeout cancels nothing in the engine: work a caller gave up on still
 *   happens at the provider, which is what makes a blind retry dangerous.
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

const CUSTOMERS: Partial<NodeConfig> = {
  rps: 150,
  traffic: 'steady',
};
const CHECKOUT: Partial<NodeConfig> = {
  capacity: 32,
  serviceMs: 5,
  serviceCv: 0.3,
};
const PSP: Partial<NodeConfig> = {
  capacity: 64,
  serviceMs: 40,
  serviceCv: 0.3,
  chargeable: 1,
};
const LEDGER: Partial<NodeConfig> = {
  capacity: 12,
  serviceMs: 20,
  serviceCv: 0.3,
  queueLimit: 128,
};

/** How much slower the provider gets, and when. */
export const SLOW_FACTOR = 6;
export const SLOW_AT_MS = 5000;

/** The deadline step 2 sets, and the longer one its what-if tries. */
export const DEADLINE_MS = 250;
export const LONG_DEADLINE_MS = 400;
export const TRIES = 2;

/** The ledger step: lighter load, a deadline above the provider's healthy time. */
export const LEDGER_RPS = 100;
export const LEDGER_DEADLINE_MS = 300;
export const FLUSH_EVERY_MS = 2000;
/**
 * The ledger restarts 2.5 s after the design opens (after a flush at 2 s, so
 * there is something to lose), then every 6 s for ten minutes, so no step or
 * what-if waits long for one. It is down for 1 s each time.
 */
export const LEDGER_RESTARTS_MS: readonly number[] = Array.from(
  { length: 100 },
  (_, i) => 2500 + i * 6000,
);
export const LEDGER_DOWN_MS = 1000;

/** The design before any step: customers, a checkout service, and the provider. */
export function startDesign(): Topology {
  return layoutTopology({
    nodes: [
      node('client', 'client', 'Customers', CUSTOMERS),
      node('checkout', 'service', 'Checkout', CHECKOUT),
      node('psp', 'service', 'Payment provider', PSP),
    ],
    edges: [edge('client', 'checkout'), edge('checkout', 'psp')],
  });
}

/** Step 1: the provider becomes six times slower, five seconds in. */
export function withSlowProvider(t: Topology): Topology {
  const slow: FaultEvent = {
    atMs: SLOW_AT_MS,
    action: 'inject',
    nodeId: 'psp',
    kind: 'slow',
    opts: { factor: SLOW_FACTOR },
  };
  return { ...t, faults: [slow] };
}

/** Step 5: a ledger after the provider, a calmer load, and the ledger restarting. */
export function withLedger(t: Topology): Topology {
  const restarts: FaultEvent[] = LEDGER_RESTARTS_MS.map((atMs) => ({
    atMs,
    action: 'inject',
    nodeId: 'ledger',
    kind: 'restart',
    opts: { downMs: LEDGER_DOWN_MS },
  }));
  const next = layoutTopology({
    ...t,
    nodes: [
      ...t.nodes.map((n) => {
        if (n.id === 'client')
          return { ...n, config: { ...n.config, rps: LEDGER_RPS } };
        if (n.id === 'checkout') {
          return {
            ...n,
            config: { ...n.config, timeoutMs: LEDGER_DEADLINE_MS, retries: 0 },
          };
        }
        return n;
      }),
      node('ledger', 'db', 'Ledger', { ...LEDGER, flushEveryMs: FLUSH_EVERY_MS }),
    ],
    edges: [...t.edges, edge('psp', 'ledger')],
  });
  return { ...next, faults: restarts };
}

/** The last step: the ledger writes to disk before it says saved, so a restart loses nothing. */
export function withDurableLedger(t: Topology): Topology {
  return {
    ...t,
    // One restart to show it surviving, not one every few seconds.
    faults: t.faults?.slice(0, 1),
    nodes: t.nodes.map((n) =>
      n.id === 'ledger' ? { ...n, config: { ...n.config, flushEveryMs: 0 } } : n,
    ),
  };
}
