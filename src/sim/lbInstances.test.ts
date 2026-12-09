import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, Topology } from './types';

/**
 * A load balancer with equal weights sends each request to the least-loaded
 * server, and load is queued plus busy over the slots of every live instance.
 *
 * It used to divide by one instance's capacity (#160, BS-H8), so a server
 * running four copies looked as full as one running a single copy at the same
 * depth, and losing a machine did not move any traffic to its peer.
 */

const node = (id: string, kind: NodeKind, o: Partial<NodeConfig> = {}) => ({
  id,
  kind,
  label: id,
  x: 0,
  y: 0,
  config: { ...defaultConfig(kind), ...o },
});

const SERVER: Partial<NodeConfig> = {
  capacity: 4,
  instances: 1,
  serviceMs: 20,
  serviceCv: 0,
  queueLimit: 64,
};

function behindLb(rps: number, servers: Record<string, Partial<NodeConfig>>): Topology {
  const ids = Object.keys(servers);
  return {
    nodes: [
      node('client', 'client', { rps, timeoutMs: 5000, retries: 0 }),
      // Wide enough that the balancer itself is never the bottleneck.
      node('lb', 'lb', { capacity: 1000, serviceMs: 0, queueLimit: 1000 }),
      ...ids.map((id) => node(id, 'service', { ...SERVER, ...servers[id] })),
    ],
    edges: [
      { id: 'c->lb', from: 'client', to: 'lb', weight: 1 },
      ...ids.map((id) => ({ id: `lb->${id}`, from: 'lb', to: id, weight: 1 })),
    ],
  };
}

function run(e: Engine, ms: number): void {
  for (let t = 0; t < ms; t += 1000 / 60) e.advance(1000 / 60);
}

describe('a least-loaded load balancer counts every instance', () => {
  it('sends more to a server running four copies than to one running one', () => {
    // s1 tops out at 4 x 1 x 1000/20 = 200 rps and s4 at 4 x 4 x 1000/20 =
    // 800 rps. Dividing by one copy's slots, s1 completed more than s4.
    const e = new Engine(behindLb(300, { s1: {}, s4: { instances: 4 } }), 1);
    run(e, 4000);
    const n = e.snapshot().nodes;
    expect(n.s4.totalCompleted).toBeGreaterThan(2 * n.s1.totalCompleted);
  });

  it('moves traffic off a server that has lost one of its machines', () => {
    // Both run two copies. Losing one leaves a has 4 slots to b's 8, so b
    // should now take the larger share.
    const e = new Engine(
      behindLb(300, { a: { instances: 2 }, b: { instances: 2 } }),
      1,
    );
    e.injectFailure('a', 'crash-instance');
    run(e, 4000);
    const n = e.snapshot().nodes;
    expect(n.b.totalCompleted).toBeGreaterThan(1.5 * n.a.totalCompleted);
  });

  it('still splits evenly between equal servers', () => {
    const e = new Engine(
      behindLb(300, { a: { instances: 2 }, b: { instances: 2 } }),
      1,
    );
    run(e, 4000);
    const n = e.snapshot().nodes;
    const ratio = n.a.totalCompleted / n.b.totalCompleted;
    expect(ratio).toBeGreaterThan(0.8);
    expect(ratio).toBeLessThan(1.25);
  });
});
