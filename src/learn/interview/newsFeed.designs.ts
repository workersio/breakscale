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
 * The news feed, one design per step, each built from the one before.
 *
 * Two stand-ins, both said out loud in the copy so no claim is false:
 *  - the engine does not run one query per account you follow, so the
 *    posts database is given a slower read to stand for "many lookups";
 *  - the engine has no per-account follower count, so a huge account is a
 *    second path whose every job takes far longer.
 * Fan-out is the number of subscriber edges drawn from the topic: four
 * follower feeds stand in for "every follower".
 *
 * The arithmetic, so the lesson is not an accident:
 *   posts: 12 slots / 60ms           200/s of reads, the smallest ceiling
 *   feed service: 64 slots / 10ms    6,400/s, never the limit
 *   fan-out workers: 4 slots, each job waits on its writes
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

const FEED_API: Partial<NodeConfig> = {
  capacity: 256,
  serviceMs: 10,
  serviceCv: 0.5,
  queueLimit: 256,
};
/** One read of the posts: slower than a lookup, standing in for many of them. */
const POSTS: Partial<NodeConfig> = {
  capacity: 12,
  serviceMs: 60,
  serviceCv: 0.5,
  queueLimit: 48,
  readFraction: 1,
};
const FOLLOWS: Partial<NodeConfig> = {
  capacity: 8,
  serviceMs: 6,
  serviceCv: 0.5,
  queueLimit: 64,
  traversalDepth: 1,
};
const FEED_CACHE: Partial<NodeConfig> = {
  capacity: 64,
  serviceMs: 2,
  serviceCv: 0.4,
  queueLimit: 512,
  hitRate: 0.95,
};
const FEED_LIST: Partial<NodeConfig> = {
  capacity: 8,
  serviceMs: 8,
  serviceCv: 0.5,
  queueLimit: 64,
  readFraction: 0,
  lockMs: 0,
};
const POST_API: Partial<NodeConfig> = {
  capacity: 32,
  serviceMs: 10,
  serviceCv: 0.5,
  queueLimit: 64,
};
const FAN_Q: Partial<NodeConfig> = { queueLimit: 600 };
const FAN_WORKERS: Partial<NodeConfig> = {
  capacity: 8,
  serviceMs: 100,
  serviceCv: 0.5,
};
const NOTIFY: Partial<NodeConfig> = {
  capacity: 8,
  serviceMs: 8,
  serviceCv: 0.5,
  queueLimit: 64,
};
const BIG_Q: Partial<NodeConfig> = { queueLimit: 400 };
const BIG_WORKERS: Partial<NodeConfig> = {
  capacity: 4,
  serviceMs: 300,
  serviceCv: 0.3,
};
const BIG_STORE: Partial<NodeConfig> = {
  capacity: 16,
  serviceMs: 20,
  serviceCv: 0.5,
  queueLimit: 64,
  readFraction: 0,
  lockMs: 0,
};
const BIG_RECENT: Partial<NodeConfig> = {
  capacity: 64,
  serviceMs: 2,
  serviceCv: 0.4,
  queueLimit: 512,
  cacheKeys: 48,
};
export const REMEMBERED_FEEDS: Partial<NodeConfig> = {
  cacheKeys: 64,
  cacheTtlMs: 30_000,
  hitRate: 0,
};
export const SMALL_FEED_CACHE: Partial<NodeConfig> = { cacheKeys: 6 };
/** A burst of posts, then quiet. */
export const POST_BURSTS: Partial<NodeConfig> = {
  rps: 20,
  traffic: 'herd',
  trafficPeriodS: 5,
  herdSize: 150,
  herdSpreadMs: 0,
};
/** How unevenly feeds are read once readers are the same people over and over. */
export const HOT_READS = 1.3;
/** One post nearly everyone is reading. */
export const VIRAL_POST = 2;

/** One lookup of one post, once the many-lookups stand-in is gone. */
const ONE_LOOKUP_MS = 50;

const FOLLOWERS = ['feed-a', 'feed-b', 'feed-c', 'feed-d'] as const;

export function startDesign(): Topology {
  return layoutTopology({
    nodes: [
      node('readers', 'client', 'Readers', { rps: 600, timeoutMs: 2000 }),
      node('feed', 'service', 'Feed service', FEED_API),
    ],
    edges: [edge('readers', 'feed')],
  });
}

function without(t: Topology, ids: string[]): Topology {
  const gone = new Set(ids);
  return {
    ...t,
    nodes: t.nodes.filter((n) => !gone.has(n.id)),
    edges: t.edges.filter((e) => !gone.has(e.from) && !gone.has(e.to)),
  };
}

function withNodes(
  t: Topology,
  nodes: SimNode[],
  edges: SimEdge[],
  dropEdges: string[] = [],
): Topology {
  const gone = new Set(dropEdges);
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

/** Step 1: every feed open looks up who you follow, then reads their posts. */
export function withReadTimeFeed(t: Topology): Topology {
  return withNodes(
    t,
    [
      node('follows', 'graphdb', 'Follows lookup', FOLLOWS),
      node('posts', 'db', 'Posts database', POSTS),
    ],
    [edge('feed', 'follows'), edge('feed', 'posts')],
  );
}

/** Step 2: a post is written once into the posts, then into every follower's feed. */
export function withWriteTimeFeed(t: Topology): Topology {
  // A read is one lookup of a ready list now, so the stand-in for many lookups goes.
  return withNodes(
    configOf(t, 'posts', { serviceMs: ONE_LOOKUP_MS, readFraction: 0.9 }),
    [
      node('feed-cache', 'cache', 'Feed cache', FEED_CACHE),
      node('poster', 'client', 'Posters', { rps: 30, timeoutMs: 2000 }),
      node('post-api', 'service', 'Post service', POST_API),
      node('topic', 'pubsub', 'Feed fan-out'),
      ...FOLLOWERS.map((id, i) => node(id, 'db', `Follower feed ${i + 1}`, FEED_LIST)),
    ],
    [
      edge('feed', 'feed-cache'),
      edge('feed-cache', 'posts'),
      edge('poster', 'post-api'),
      edge('post-api', 'posts'),
      edge('post-api', 'follows'),
      edge('post-api', 'topic'),
      ...FOLLOWERS.map((id) => edge('topic', id)),
    ],
    ['feed->follows', 'feed->posts'],
  );
}

/** Step 3: posts burst in; a queue and workers do the fan-out and the alerts. */
export function withBackgroundFanOut(t: Topology): Topology {
  return withNodes(
    t,
    [
      node('fan-q', 'queue', 'Fan-out queue', FAN_Q),
      node('fan-workers', 'worker', 'Fan-out workers', FAN_WORKERS),
      node('notify', 'service', 'Notification sender', NOTIFY),
    ],
    [
      edge('post-api', 'fan-q'),
      edge('fan-q', 'fan-workers'),
      edge('fan-workers', 'topic'),
      edge('fan-workers', 'notify'),
    ],
    ['post-api->topic'],
  );
}

/** Step 3 setup: the posters' load comes in bursts. */
export function withBursts(t: Topology): Topology {
  return configOf(t, 'poster', POST_BURSTS);
}

/** Step 4 setup: the burst is over and posts arrive evenly again. */
export function withSteadyPosts(t: Topology): Topology {
  return configOf(t, 'poster', { traffic: 'steady', rps: 20 });
}

/** Step 4: one huge account posts; its fan-out is a far longer job on its own path. */
export function withBigAccount(t: Topology): Topology {
  return withNodes(
    t,
    [
      node('big-poster', 'client', 'Huge account', { rps: 30, timeoutMs: 2000 }),
      node('big-q', 'queue', 'Huge fan-out queue', BIG_Q),
      node('big-workers', 'worker', 'Huge fan-out workers', BIG_WORKERS),
      node('big-feeds', 'db', 'Millions of feeds', BIG_STORE),
    ],
    [
      edge('big-poster', 'big-q'),
      edge('big-q', 'big-workers'),
      edge('big-workers', 'big-feeds'),
    ],
  );
}

/** Step 5: no fan-out for the huge account; readers merge its recent posts in at read time. */
export function withHybrid(t: Topology): Topology {
  const next = without(t, ['big-poster', 'big-q', 'big-workers', 'big-feeds']);
  return configOf(
    withNodes(
      next,
      [node('big-recent', 'cache', 'Huge account recent posts', BIG_RECENT)],
      [edge('feed', 'big-recent'), edge('big-recent', 'posts')],
    ),
    'readers',
    { keySkew: HOT_READS },
  );
}

/** When the feed cache restarts in step six, and how long it stays down. */
export const CACHE_RESTART_AT_MS = 3000;
export const CACHE_DOWN_MS = 1500;

/** Step six's button: the feed cache holds real feeds, then restarts once it is warm. */
export function withRememberedFeeds(t: Topology): Topology {
  const restart: FaultEvent = {
    atMs: CACHE_RESTART_AT_MS,
    action: 'inject',
    nodeId: 'feed-cache',
    kind: 'restart',
    opts: { downMs: CACHE_DOWN_MS },
  };
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === 'feed-cache'
        ? { ...n, config: { ...n.config, ...REMEMBERED_FEEDS } }
        : n,
    ),
    faults: [restart],
  };
}

/** The last step runs without the scripted restart, so its numbers are the settled ones. */
export function withoutFaults(t: Topology): Topology {
  const { faults: _gone, ...rest } = t;
  return rest;
}
