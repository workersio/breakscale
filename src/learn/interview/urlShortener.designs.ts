import { defaultConfig } from '../../sim/presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode, Topology } from '../../sim/types';
import { layoutTopology } from './layout';

/* ------------------------------------------------------------------ *
 * The URL shortener, one design per step, each built from the one before.
 *
 * Ids are fixed so a part keeps its identity as the design grows, which is
 * what lets the canvas grow in place instead of being redrawn.
 *
 * The arithmetic, so the lesson is not an accident:
 *   api:  8 slots / 20ms            400/s of its own work per server
 *   db:   8 slots / 30ms            about 267/s, the smallest ceiling
 *   a redirect is a read of one short link; 95% of what the database sees
 *   is reads, the rest are new links being made.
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

const API: Partial<NodeConfig> = {
  capacity: 64,
  serviceMs: 20,
  serviceCv: 0.5,
  queueLimit: 64,
};
const DB: Partial<NodeConfig> = {
  capacity: 12,
  serviceMs: 30,
  serviceCv: 0.7,
  queueLimit: 48,
  readFraction: 0.95,
};
const CACHE: Partial<NodeConfig> = {
  capacity: 64,
  serviceMs: 2,
  serviceCv: 0.4,
  queueLimit: 512,
  cacheKeys: 24,
};
const CLICKS: Partial<NodeConfig> = {
  rps: 150,
  timeoutMs: 2000,
  traffic: 'spike',
  trafficPeriodS: 6,
};
const WORKER: Partial<NodeConfig> = { capacity: 4, serviceMs: 30, serviceCv: 0.5 };
/** How unevenly links are clicked: the hottest takes about a quarter of all clicks. */
export const HOT_LINKS = 1.3;

/** The design before any step: one API server and one database, a gentle load. */
export function startDesign(): Topology {
  return layoutTopology({
    nodes: [
      node('client', 'client', 'People clicking links', { rps: 100, timeoutMs: 2000 }),
      node('api', 'service', 'API server', API),
      node('db', 'db', 'Database', DB),
    ],
    edges: [edge('client', 'api'), edge('api', 'db')],
  });
}

function withNodes(
  t: Topology,
  nodes: SimNode[],
  edges: SimEdge[],
  drop: string[] = [],
): Topology {
  const gone = new Set(drop);
  return layoutTopology({
    ...t,
    nodes: [...t.nodes, ...nodes],
    edges: [...t.edges.filter((e) => !gone.has(e.id)), ...edges],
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

/** Raise the clients' load. */
export function withLoad(t: Topology, rps: number): Topology {
  return configOf(t, 'client', { rps });
}

/** A load balancer and two more API servers in front of the same database. */
export function withMoreServers(t: Topology): Topology {
  return withNodes(
    t,
    [
      node('lb', 'lb', 'Load balancer'),
      node('api2', 'service', 'API server 2', API),
      node('api3', 'service', 'API server 3', API),
    ],
    [
      edge('client', 'lb'),
      edge('lb', 'api'),
      edge('lb', 'api2'),
      edge('lb', 'api3'),
      edge('api2', 'db'),
      edge('api3', 'db'),
    ],
    ['client->api'],
  );
}

/** A cache between the servers and the database, and a few links far hotter than the rest. */
export function withCache(t: Topology): Topology {
  const next = withNodes(
    t,
    [node('cache', 'cache', 'Cache', CACHE)],
    [
      edge('api', 'cache'),
      edge('api2', 'cache'),
      edge('api3', 'cache'),
      edge('cache', 'db'),
    ],
    ['api->db', 'api2->db', 'api3->db'],
  );
  return configOf(next, 'client', { keySkew: HOT_LINKS });
}

/** Click counts arrive in bursts and go straight into the database. */
export function withClicks(t: Topology): Topology {
  return withNodes(
    t,
    [node('clicks', 'client', 'Click counts', CLICKS)],
    [edge('clicks', 'db')],
  );
}

/** A queue and a worker between the click counts and the database. */
export function withClickQueue(t: Topology): Topology {
  return withNodes(
    t,
    [
      node('queue', 'queue', 'Click queue', {
        serviceMs: 1,
        serviceCv: 0.2,
        queueLimit: 5000,
      }),
      node('worker', 'worker', 'Click worker', WORKER),
    ],
    [edge('clicks', 'queue'), edge('queue', 'worker'), edge('worker', 'db')],
    ['clicks->db'],
  );
}
