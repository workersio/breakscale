import { defaultConfig } from '../../sim/presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode, Topology } from '../../sim/types';
import { layoutTopology } from './layout';

/* ------------------------------------------------------------------ *
 * The video streaming site, one design per step, each built from the one
 * before. Ids are fixed so a part keeps its identity as the design grows.
 *
 * In the engine a request is one small fetch (think one video chunk), not a
 * whole file: there are no file sizes, no bandwidth and no dollars.
 *
 * The arithmetic, so the lesson is not an accident:
 *   servers: 32 slots / 30ms, which is about 1,000/s of their own work, but
 *            a fetch holds its slot while storage answers (90ms), so about
 *            32 / 120ms = 267/s get through
 *   storage: 64 slots / 90ms, about 700/s, and it is not the limit
 *   farm:    1 box x 2 jobs / 1.2s = about 1.7 jobs/s; 16 boxes about 26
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

/** How unevenly videos are watched: a few take most of the views. */
export const HOT_VIDEOS = 1.3;
/** Views a second for the gentle opening design, and for the flood. */
export const GENTLE_RPS = 100;
export const FLOOD_RPS = 600;
/** Videos the edge can hold, out of the 64 the engine tracks. */
export const EDGE_SMALL = 16;
export const EDGE_BIG = 48;
/** Uploads a second: the trickle, and the burst the farm cannot keep up with. */
export const TRICKLE_RPS = 1;
export const BURST_RPS = 10;
/** Encoders in the bigger farm. */
export const BIG_FARM = 16;

const VIEWERS: Partial<NodeConfig> = {
  rps: GENTLE_RPS,
  keySkew: HOT_VIDEOS,
  timeoutMs: 2000,
};
const SERVERS: Partial<NodeConfig> = {
  capacity: 32,
  serviceMs: 30,
  serviceCv: 0.5,
  queueLimit: 64,
};
const EDGE: Partial<NodeConfig> = {
  capacity: 256,
  serviceMs: 2,
  serviceCv: 0.3,
  queueLimit: 2048,
  cacheKeys: EDGE_SMALL,
};
const UPLOADERS: Partial<NodeConfig> = { rps: TRICKLE_RPS, timeoutMs: 4000 };
const ENCODE_QUEUE: Partial<NodeConfig> = {
  serviceMs: 1,
  serviceCv: 0.2,
  queueLimit: 5000,
};
const FARM: Partial<NodeConfig> = {
  instances: 1,
  capacity: 2,
  serviceMs: 1200,
  queueLimit: 8,
  renditions: 4,
};

/** The design before any step: viewers, video servers and object storage. */
export function startDesign(): Topology {
  return layoutTopology({
    nodes: [
      node('viewers', 'client', 'Viewers', VIEWERS),
      node('servers', 'service', 'Video servers', SERVERS),
      node('blobs', 'objectstore', 'Object storage'),
    ],
    edges: [edge('viewers', 'servers'), edge('servers', 'blobs')],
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

/** A CDN between the viewers and the video servers. */
export function withCdn(t: Topology): Topology {
  return layoutTopology({
    ...t,
    nodes: [...t.nodes, node('cdn', 'cdn', 'CDN', EDGE)],
    edges: [
      ...t.edges.filter((e) => e.id !== 'viewers->servers'),
      edge('viewers', 'cdn'),
      edge('cdn', 'servers'),
    ],
  });
}

/** Views are back to a few hits and a long tail, before uploads are added. */
export function backToHits(t: Topology): Topology {
  return configOf(t, 'viewers', { keySkew: HOT_VIDEOS });
}

/** An upload path of its own: uploaders, a waiting line, an encode farm, the same storage. */
export function withUploads(t: Topology): Topology {
  return layoutTopology({
    ...t,
    nodes: [
      ...t.nodes,
      node('uploaders', 'client', 'Uploaders', UPLOADERS),
      node('encodeq', 'queue', 'Encode queue', ENCODE_QUEUE),
      node('farm', 'transcoder', 'Encode farm', FARM),
    ],
    edges: [
      ...t.edges,
      edge('uploaders', 'encodeq'),
      edge('encodeq', 'farm'),
      edge('farm', 'blobs'),
    ],
  });
}

/** Uploads arrive in a wave, faster than one encoder box finishes them. */
export function withBurst(t: Topology): Topology {
  return configOf(t, 'uploaders', { rps: BURST_RPS });
}
