import { defaultConfig } from '../../sim/presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode, Topology } from '../../sim/types';
import { layoutTopology } from './layout';

/* ------------------------------------------------------------------ *
 * "Scale from zero", one design per step, each built from the one before.
 *
 * Steps 1 to 4 grow one design (client, lb, web, cache, db). Steps 5 and 6
 * add paths of their own beside it so the main picture stays readable.
 *
 * The arithmetic, so the lesson is not an accident:
 *   web:  10 slots / 25ms   about 400/s per server
 *   db:   12 slots / 30ms   about 400/s, and at 90% reads it is the smaller
 *         share of the work once a cache answers most of it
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

const WEB: Partial<NodeConfig> = {
  capacity: 10,
  serviceMs: 25,
  serviceCv: 0.5,
  queueLimit: 64,
};
const DB: Partial<NodeConfig> = {
  capacity: 12,
  serviceMs: 30,
  serviceCv: 0.7,
  queueLimit: 48,
  readFraction: 0.9,
};
const CACHE: Partial<NodeConfig> = {
  capacity: 64,
  serviceMs: 2,
  serviceCv: 0.4,
  queueLimit: 512,
  cacheKeys: 24,
};
const COPIES: Partial<NodeConfig> = {
  ...DB,
  replicaCount: 3,
  replicationLagMs: 200,
};
const UPLOADS: Partial<NodeConfig> = {
  rps: 2,
  traffic: 'herd',
  trafficPeriodS: 5,
  herdSize: 80,
  herdSpreadMs: 0,
  timeoutMs: 2000,
};
const RESIZER: Partial<NodeConfig> = {
  capacity: 4,
  serviceMs: 400,
  serviceCv: 0.3,
  queueLimit: 8,
};
const LINE: Partial<NodeConfig> = { serviceMs: 1, serviceCv: 0.2, queueLimit: 400 };
const WORKERS: Partial<NodeConfig> = { capacity: 16, serviceMs: 400, serviceCv: 0.3 };
const WRITERS: Partial<NodeConfig> = { rps: 800, timeoutMs: 2000 };
const STORE: Partial<NodeConfig> = {
  shardCount: 1,
  shardCapacity: 8,
  serviceMs: 30,
  serviceCv: 0.5,
  queueLimit: 32,
  hotKeyFraction: 0,
};

export const FIRST_RPS = 600;
export const GROWN_RPS = 2400;
export const GROWN_WEB = 14;
export const HOT_ITEMS = 1.3;

/** The design before any step: one web server and one database, a gentle load. */
export function startDesign(): Topology {
  return layoutTopology({
    nodes: [
      node('client', 'client', 'Visitors', { rps: 100, timeoutMs: 2000 }),
      node('web', 'service', 'Web server', WEB),
      node('db', 'db', 'Database', DB),
    ],
    edges: [edge('client', 'web'), edge('web', 'db')],
  });
}

function configOf(t: Topology, id: string, patch: Partial<NodeConfig>): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === id ? { ...n, config: { ...n.config, ...patch } } : n,
    ),
  };
}

function rewire(
  t: Topology,
  add: SimNode[],
  edges: SimEdge[],
  dropEdges: string[] = [],
  dropNodes: string[] = [],
): Topology {
  const goneE = new Set(dropEdges);
  const goneN = new Set(dropNodes);
  return layoutTopology({
    ...t,
    nodes: [...t.nodes.filter((n) => !goneN.has(n.id)), ...add],
    edges: [...t.edges.filter((e) => !goneE.has(e.id)), ...edges],
  });
}

/** Step 1's button: far more visitors. */
export function withVisitors(t: Topology): Topology {
  return configOf(t, 'client', { rps: FIRST_RPS });
}

/** A load balancer and three copies of the web server. */
export function withMoreWeb(t: Topology): Topology {
  const next = rewire(
    t,
    [node('lb', 'lb', 'Load balancer')],
    [edge('client', 'lb'), edge('lb', 'web')],
    ['client->web'],
  );
  return {
    ...next,
    nodes: next.nodes.map((n) =>
      n.id === 'web'
        ? { ...n, label: 'Web servers', config: { ...n.config, instances: 3 } }
        : n,
    ),
  };
}

/** A cache between the web servers and the database, and a few items far hotter. */
export function withCache(t: Topology): Topology {
  const next = rewire(
    t,
    [node('cache', 'cache', 'Cache', CACHE)],
    [edge('web', 'cache'), edge('cache', 'db')],
    ['web->db'],
  );
  return configOf(next, 'client', { keySkew: HOT_ITEMS });
}

/** Traffic has grown: more visitors, and enough web servers that they are not the limit. */
export function withGrowth(t: Topology): Topology {
  return configOf(configOf(t, 'client', { rps: GROWN_RPS }), 'web', {
    instances: GROWN_WEB,
  });
}

/** The database becomes a primary plus read copies. */
export function withCopies(t: Topology): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === 'db'
        ? {
            ...n,
            kind: 'replica' as const,
            label: 'Database + copies',
            config: { ...defaultConfig('replica'), ...COPIES },
          }
        : n,
    ),
  };
}

/** Visitors to the main site stop, so what is measured is the new path alone. */
export function withSiteQuiet(t: Topology): Topology {
  return configOf(t, 'client', { rps: 0 });
}

/** Photo uploads on a path of their own, straight into a slow processing service. */
export function withUploads(t: Topology): Topology {
  return rewire(
    t,
    [
      node('uploads', 'client', 'Uploads', UPLOADS),
      node('resizer', 'service', 'Photo resizer', RESIZER),
    ],
    [edge('uploads', 'resizer')],
  );
}

/** A queue and workers in place of the resizer being asked directly. */
export function withQueue(t: Topology): Topology {
  return rewire(
    t,
    [
      node('line', 'queue', 'Job queue', LINE),
      node('workers', 'worker', 'Workers', WORKERS),
    ],
    [edge('uploads', 'line'), edge('line', 'workers')],
    ['uploads->resizer'],
    ['resizer'],
  );
}

/** Uploads pause, so what is measured is the write path alone. */
export function withUploadsQuiet(t: Topology): Topology {
  return configOf(t, 'uploads', { rps: 0 });
}

/** A busy write store on a path of its own, still one shard. */
export function withWrites(t: Topology): Topology {
  return rewire(
    t,
    [
      node('writers', 'client', 'Writers', WRITERS),
      node('store', 'shard', 'Write store', STORE),
    ],
    [edge('writers', 'store')],
  );
}

/** Everything at once: the main site, the uploads and the writes all running. */
export function withEverything(t: Topology): Topology {
  return configOf(configOf(t, 'client', { rps: GROWN_RPS }), 'uploads', {
    rps: UPLOADS.rps,
  });
}
