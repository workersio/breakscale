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
 * The message queue, one design per step, each built from the one before.
 *
 * The arithmetic, so the lessons are not an accident:
 *   step 1  the sender sends 120 a second at its base, in a burst of 4x for
 *           the last tenth of every 4 s cycle. The worker holds a slot for
 *           its own 5 ms plus the store's 35 ms, so 6 slots finish about 150
 *           a second: a burst of about 190 jobs arrives and about 100 are
 *           still waiting at the peak. The line keeps 150, so it fits. A
 *           worker down for 4 s (a whole cycle) overflows it.
 *   step 2  a steady 120 a second into a log of 2 lanes. A reader finishes
 *           one message per lane at a time, so a group finishes at most
 *           lanes x 1000 / its own ms. Billing: 2 x 25 = about 50 a second,
 *           so it falls behind. Alerts: 2 x 250 = about 500, so it does not.
 *   step 3  billing's readers go from 2 to 8. Lanes stay 2, so the ceiling
 *           stays 2 x 25 = about 50 a second: the extra readers sit idle.
 *   step 4  lanes go from 2 to 8, so the ceiling is 8 x 25 = about 200 a
 *           second, above the 120 sent, and the group keeps up. (The engine
 *           starts a log's readers over when its lanes change, so this step
 *           is a fresh run and the test checks the 4x ceiling at a load too
 *           big to keep up with.)
 *   step 5  retention (queueLimit) is a total across all lanes. Billing is
 *           slowed to 8 x 1000 / 400 = about 20 a second, so it falls behind
 *           by about 100 a second and meets the 200 messages the log keeps.
 *   step 6  a queue and a worker charge a store, and the cable between them
 *           hands some messages over twice. Keys at the store stop a repeat.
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

/** Step 1: a burst every cycle, then quiet. */
export const BURST_RPS = 120;
export const BURST_PERIOD_S = 4;
export const QUEUE_LIMIT = 150;
export const OUTAGE_MS = 4000;

const SENDERS: Partial<NodeConfig> = {
  rps: BURST_RPS,
  traffic: 'spike',
  trafficPeriodS: BURST_PERIOD_S,
};
const API: Partial<NodeConfig> = { capacity: 32, serviceMs: 5, serviceCv: 0.2 };
const SLOW_STORE: Partial<NodeConfig> = {
  capacity: 6,
  serviceMs: 35,
  serviceCv: 0.2,
  queueLimit: 32,
};
const WORKER: Partial<NodeConfig> = { capacity: 6, serviceMs: 5, serviceCv: 0.2 };

/** Steps 2 to 5: a steady stream of messages, and readers that do no downstream work. */
export const STREAM_RPS = 120;
export const LANES = 2;
export const MORE_LANES = 8;
export const READERS = 2;
export const MANY_READERS = 8;
export const MORE_READERS = 16;
export const BILLING_MS = 40;
export const SLOW_BILLING_MS = 400;
export const ALERTS_MS = 4;
export const LONG_RETENTION = 20000;
export const SHORT_RETENTION = 200;
export const LONGER_RETENTION = 400;
export const SLOW_ALERTS = 100;
export const HOT_SKEW = 2;

/** Step 6: the payment store behind a queue, and how many messages the cable repeats. */
export const ORDERS_RPS = 100;
export const REPEAT_RATE = 0.2;

/** The design before any step: senders hand work straight to a store that cannot keep up in a burst. */
export function startDesign(): Topology {
  return layoutTopology({
    nodes: [
      node('client', 'client', 'Senders', SENDERS),
      node('api', 'service', 'API', API),
      node('db', 'db', 'Store', SLOW_STORE),
    ],
    edges: [edge('client', 'api'), edge('api', 'db')],
  });
}

/** Step 1: a queue and a worker between the API and the store. */
export function withQueue(t: Topology): Topology {
  return layoutTopology({
    nodes: [
      ...t.nodes,
      node('queue', 'queue', 'Queue', { queueLimit: QUEUE_LIMIT }),
      node('worker', 'worker', 'Worker', WORKER),
    ],
    edges: [
      edge('client', 'api'),
      edge('api', 'queue'),
      edge('queue', 'worker'),
      edge('worker', 'db'),
    ],
  });
}

/** Step 2: the queue becomes a log with two lanes and two reader groups, billing slow and alerts quick. */
export function withLog(t: Topology): Topology {
  const keep = t.nodes
    .filter((n) => n.id === 'client' || n.id === 'api')
    .map((n) =>
      n.id === 'client'
        ? { ...n, config: { ...n.config, traffic: 'steady' as const } }
        : n,
    );
  return layoutTopology({
    nodes: [
      ...keep,
      node('broker', 'streambroker', 'Log', {
        partitions: LANES,
        queueLimit: LONG_RETENTION,
      }),
      node('billing', 'worker', 'Billing reader', {
        capacity: 1,
        instances: READERS,
        serviceMs: BILLING_MS,
        serviceCv: 0.2,
      }),
      node('alerts', 'worker', 'Alerts reader', {
        capacity: 1,
        instances: READERS,
        serviceMs: ALERTS_MS,
        serviceCv: 0.2,
      }),
    ],
    edges: [
      edge('client', 'api'),
      edge('api', 'broker'),
      edge('broker', 'billing'),
      edge('broker', 'alerts'),
    ],
  });
}

/** Step 4: the log gets more lanes. A fresh start, since the engine starts a log's readers over when its lanes change. */
export function withMoreLanes(t: Topology): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === 'broker' ? { ...n, config: { ...n.config, partitions: MORE_LANES } } : n,
    ),
  };
}

/** Step 5: the log keeps only a few messages, so a slow reader can fall off the end. */
export function withShortRetention(t: Topology): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === 'broker'
        ? { ...n, config: { ...n.config, queueLimit: SHORT_RETENTION } }
        : n,
    ),
  };
}

/** Step 6: a fresh design, senders to a queue to a worker to a store that charges money. */
export function withOrders(t: Topology): Topology {
  void t;
  return layoutTopology({
    nodes: [
      node('client', 'client', 'Senders', { rps: ORDERS_RPS, traffic: 'steady' }),
      node('api', 'service', 'API', API),
      node('queue', 'queue', 'Queue', { queueLimit: QUEUE_LIMIT }),
      node('worker', 'worker', 'Worker', { capacity: 6, serviceMs: 5, serviceCv: 0.2 }),
      node('db', 'db', 'Payments store', {
        capacity: 32,
        serviceMs: 10,
        serviceCv: 0.2,
        chargeable: 1,
      }),
    ],
    edges: [
      edge('client', 'api'),
      edge('api', 'queue'),
      edge('queue', 'worker'),
      edge('worker', 'db'),
    ],
  });
}

/** Step 6's button: the cable from the worker to the store hands some messages over twice. */
export function withRepeats(t: Topology): Topology {
  const repeat: FaultEvent = {
    atMs: 0,
    action: 'duplicate',
    edgeId: 'worker->db',
    rate: REPEAT_RATE,
  };
  return { ...t, faults: [repeat] };
}
