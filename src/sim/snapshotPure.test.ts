import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode, Topology } from './types';

/**
 * Reading a snapshot must not change what the simulation does next. A
 * streambroker and a shard each resized themselves from inside their stats
 * hook, so whether anyone looked decided the outcome (#160 BS-05).
 */

function node(id: string, kind: NodeKind, patch: Partial<NodeConfig> = {}): SimNode {
  return {
    id,
    kind,
    label: id,
    x: 0,
    y: 0,
    config: { ...defaultConfig(kind), ...patch },
  };
}
const edge = (id: string, from: string, to: string): SimEdge => ({
  id,
  from,
  to,
  weight: 1,
});
function step(eng: Engine, totalMs: number, dt = 10): void {
  for (let t = 0; t < totalMs; t += dt) eng.advance(dt);
}

describe('snapshot() is a pure read (BS-05)', () => {
  it('a streambroker resized and read between two edits matches one never read', () => {
    const topo: Topology = {
      nodes: [
        node('c', 'client', { rps: 80, timeoutMs: 0 }),
        node('sb', 'streambroker', { partitions: 4, queueLimit: 64 }),
        node('svc', 'service', { capacity: 1, serviceMs: 80, serviceCv: 0 }),
      ],
      edges: [edge('e1', 'c', 'sb'), edge('e2', 'sb', 'svc')],
    };
    const observed = new Engine(structuredClone(topo), 1515);
    const unobserved = new Engine(structuredClone(topo), 1515);
    for (const e of [observed, unobserved]) {
      step(e, 500);
      e.updateNodeConfig('c', { rps: 0 });
      e.updateNodeConfig('sb', { partitions: 2 });
    }
    observed.snapshot();
    for (const e of [observed, unobserved]) {
      e.updateNodeConfig('sb', { partitions: 4 });
      step(e, 5000, 50);
    }
    expect(observed.snapshot().nodes['svc']!.totalCompleted).toBe(
      unobserved.snapshot().nodes['svc']!.totalCompleted,
    );
  });

  it('a shard shrunk and read straight away matches one never read', () => {
    const topo: Topology = {
      nodes: [
        node('c', 'client', { rps: 400 }),
        node('sh', 'shard', {
          shardCount: 4,
          shardCapacity: 1,
          serviceMs: 50,
          queueLimit: 200,
          hotKeyFraction: 0,
        }),
      ],
      edges: [edge('e1', 'c', 'sh')],
    };
    const observed = new Engine(structuredClone(topo), 77);
    const unobserved = new Engine(structuredClone(topo), 77);
    for (const e of [observed, unobserved]) {
      step(e, 500, 25);
      e.updateNodeConfig('c', { rps: 0 });
      e.updateNodeConfig('sh', { shardCount: 2 });
    }
    observed.snapshot();
    for (const e of [observed, unobserved]) step(e, 250, 25);
    expect(observed.snapshot().nodes['sh']!.totalCompleted).toBe(
      unobserved.snapshot().nodes['sh']!.totalCompleted,
    );
  });
});
