import { defaultConfig } from '../../sim/presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode, Topology } from '../../sim/types';
import { layoutTopology } from './layout';

/* ------------------------------------------------------------------ *
 * "Read your own write": one design, and two settings of the replica set.
 *
 * Client -> API Server -> Replica Set, the same three parts the "Read your own
 * write" challenge starts from.
 *
 *   Replica Set: 3 copies x 4 slots / 20 ms   about 600 reads a second
 *                the primary: 4 slots / 20 ms  about 200 writes a second
 *   300 requests a second, 85 in 100 of them reads, so the load is easy.
 *   A copy hears about a save `LAG_MS` after the primary has it, and a read
 *   of that record on a copy until then is an old read.
 *   `freshReads` sends a read of a record the copies are behind on to the
 *   primary instead.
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

/** The set's id, and how far behind its copies run once step 2 lets them. */
export const STORE = 'replicas';
export const LAG_MS = 60;

const CLIENT: Partial<NodeConfig> = { rps: 300, traffic: 'steady', timeoutMs: 2000 };
const API: Partial<NodeConfig> = {
  capacity: 192,
  serviceMs: 5,
  serviceCv: 0.4,
  queueLimit: 256,
};
const REPLICAS: Partial<NodeConfig> = {
  capacity: 4,
  serviceMs: 20,
  serviceCv: 0.5,
  queueLimit: 128,
  replicaCount: 3,
  // Step 1 shows copies that hear of a save at once; step 2 gives them a lag.
  replicationLagMs: 0,
  readFraction: 0.85,
};

/** The design before any step: copies that are never behind. */
export function startDesign(): Topology {
  return layoutTopology({
    nodes: [
      node('client', 'client', 'Client', CLIENT),
      node('api', 'service', 'API Server', API),
      node(STORE, 'replica', 'Replica Set', REPLICAS),
    ],
    edges: [edge('client', 'api'), edge('api', STORE)],
  });
}

/** What step 2's button changes in the set. */
export const TRAIL: Partial<NodeConfig> = { replicationLagMs: LAG_MS };

/** What step 3's button changes in the set. */
export const FROM_PRIMARY: Partial<NodeConfig> = { freshReads: 1 };
