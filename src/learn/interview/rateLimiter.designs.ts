import { defaultConfig } from '../../sim/presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode, Topology } from '../../sim/types';
import { layoutTopology } from './layout';

/* ------------------------------------------------------------------ *
 * The rate limiter, one design per step, each built from the one before.
 *
 * Ids are fixed so a part keeps its identity as the design grows.
 *
 * The arithmetic, so the lesson is not an accident:
 *   api:  16 slots / 20ms   about 800/s of its own work per server
 *   db:   16 slots / 10ms   about 1,600/s, never the limit here
 *   The engine's limiter is one token bucket per limiter part. It does not
 *   tell clients apart, so "a limit for one client" is a limiter placed on
 *   that client's own path.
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

function edge(from: string, to: string, weight = 1): SimEdge {
  return { id: `${from}->${to}`, from, to, weight };
}

/**
 * Two equal edges are chosen by "least loaded", and two idle limiters are
 * always equally loaded, so the first would take everything. A hair of
 * difference makes the choice a fair coin flip instead.
 */
const SPLIT = 1.01;

const API: Partial<NodeConfig> = {
  capacity: 16,
  serviceMs: 20,
  serviceCv: 0.5,
  queueLimit: 64,
};
const DB: Partial<NodeConfig> = {
  capacity: 16,
  serviceMs: 10,
  serviceCv: 0.5,
  queueLimit: 64,
  readFraction: 0.9,
};
const GOOD: Partial<NodeConfig> = { rps: 100, timeoutMs: 2000 };
const NOISY_CALM: Partial<NodeConfig> = { rps: 100, timeoutMs: 2000 };
export const NOISY_FLOOD: Partial<NodeConfig> = { rps: 2000 };
/** The most one client may send a second, and how many it may send at once. */
export const LIMIT: Partial<NodeConfig> = { rateLimitRps: 150, burst: 20 };
/** A client under the limit on average, that sends in clumps. */
export const CLUMPY: Partial<NodeConfig> = {
  rps: 80,
  traffic: 'bursty',
  burstSize: 10,
};
export const BIG_BUCKET: Partial<NodeConfig> = { burst: 80 };
export const SMALL_BUCKET: Partial<NodeConfig> = { burst: 3 };
/** Many servers: what the one client sends, and what each counter allows. */
const MANY: Partial<NodeConfig> = { rps: 500, traffic: 'steady' };
const SERVER_LIMIT = 100;
/** Total load that must be kept to what the servers can safely take. */
const CROWD: Partial<NodeConfig> = { rps: 800, traffic: 'steady' };
const GATE: Partial<NodeConfig> = { rateLimitRps: 300, burst: 30 };
export const SHEDDER: Partial<NodeConfig> = {
  rateLimitRps: 300,
  burst: 30,
  lowPriorityShare: 0.7,
  priorityReserve: 0.3,
};

/** The design before any step: two clients of one service, both gentle. */
export function startDesign(): Topology {
  return layoutTopology({
    nodes: [
      node('good', 'client', 'Well-behaved client', GOOD),
      node('noisy', 'client', 'Noisy client', NOISY_CALM),
      node('api', 'service', 'API server', API),
      node('db', 'db', 'Database', DB),
    ],
    edges: [edge('good', 'api'), edge('noisy', 'api'), edge('api', 'db')],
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

function relabel(t: Topology, id: string, label: string): Topology {
  return { ...t, nodes: t.nodes.map((n) => (n.id === id ? { ...n, label } : n)) };
}

function without(t: Topology, ids: readonly string[]): Topology {
  const gone = new Set(ids);
  return {
    ...t,
    nodes: t.nodes.filter((n) => !gone.has(n.id)),
    edges: t.edges.filter((e) => !gone.has(e.from) && !gone.has(e.to)),
  };
}

function withNodes(t: Topology, nodes: SimNode[], edges: SimEdge[]): Topology {
  return layoutTopology({
    ...t,
    nodes: [...t.nodes, ...nodes],
    edges: [...t.edges, ...edges],
  });
}

/** Step 1's button: the noisy client stops holding back. */
export function withFlood(t: Topology): Topology {
  return configOf(t, 'noisy', NOISY_FLOOD);
}

/** A token bucket on the noisy client's own path, in front of the service. */
export function withLimiter(t: Topology): Topology {
  const next = {
    ...t,
    edges: t.edges.filter((e) => e.id !== 'noisy->api'),
  };
  return withNodes(
    next,
    [node('limiter', 'ratelimiter', 'Rate limiter', LIMIT)],
    [edge('noisy', 'limiter'), edge('limiter', 'api')],
  );
}

/** The noisy client's script is fixed: under the limit on average, but in clumps. */
export function toClumpy(t: Topology): Topology {
  return configOf(
    configOf(relabel(t, 'noisy', 'Clumpy client'), 'noisy', CLUMPY),
    'limiter',
    SMALL_BUCKET,
  );
}

/**
 * The same client sends more again, now to two servers behind a load
 * balancer, with a limiter on each server's own share of its traffic.
 */
export function toLocalLimiters(t: Topology): Topology {
  let next = relabel(t, 'noisy', 'Busy client');
  next = configOf(next, 'noisy', { ...MANY, burstSize: undefined });
  next = without(next, ['limiter']);
  return withNodes(
    next,
    [
      node('lb', 'lb', 'Load balancer'),
      node('limiter-a', 'ratelimiter', 'Limiter on server 1', {
        rateLimitRps: SERVER_LIMIT,
        burst: 20,
      }),
      node('limiter-b', 'ratelimiter', 'Limiter on server 2', {
        rateLimitRps: SERVER_LIMIT,
        burst: 20,
      }),
      node('api2', 'service', 'API server 2', API),
    ],
    [
      edge('noisy', 'lb'),
      edge('lb', 'limiter-a'),
      edge('lb', 'limiter-b', SPLIT),
      edge('limiter-a', 'api'),
      edge('limiter-b', 'api2'),
      edge('good', 'api2', SPLIT),
      edge('api2', 'db'),
    ],
  );
}

/** One limiter in front of the load balancer, counting everything the client sends. */
export function toOneLimiter(t: Topology): Topology {
  const next = without(t, ['limiter-a', 'limiter-b']);
  const wired: Topology = {
    ...next,
    edges: [
      ...next.edges.filter((e) => e.id !== 'noisy->lb'),
      edge('lb', 'api'),
      edge('lb', 'api2'),
    ],
  };
  return withNodes(
    wired,
    [
      node('limiter', 'ratelimiter', 'One limiter in front', {
        rateLimitRps: SERVER_LIMIT,
        burst: 20,
      }),
    ],
    [edge('noisy', 'limiter'), edge('limiter', 'lb')],
  );
}

/**
 * Many people at once, some more important than others. The gate is a plain
 * limiter set to what the servers can safely take.
 */
export function toCrowd(t: Topology): Topology {
  const next = configOf(relabel(t, 'noisy', 'Everyone else'), 'noisy', CROWD);
  return relabel(configOf(next, 'limiter', GATE), 'limiter', 'Rate limiter');
}

/** The gate becomes a load shedder that fails the less important traffic first. */
export function withShedder(t: Topology): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === 'limiter'
        ? {
            ...n,
            kind: 'loadshedder' as const,
            label: 'Load shedder',
            config: { ...defaultConfig('loadshedder'), ...SHEDDER },
          }
        : n,
    ),
  };
}
