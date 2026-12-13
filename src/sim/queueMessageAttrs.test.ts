import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode } from './types';

/**
 * A queue's buffered copy of a request used to drop the request's partition
 * key and its write flag, so everything a worker pulled off a queue landed on
 * shard 0 (#160 BS-H9).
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
function step(engine: Engine, totalMs: number, dt = 10): void {
  for (let t = 0; t < totalMs; t += dt) engine.advance(dt);
}

describe('a queued message keeps its key (#160 BS-H9)', () => {
  it('spreads over the shards behind a queue and a worker', () => {
    const engine = new Engine(
      {
        nodes: [
          node('c', 'client', { rps: 100 }),
          node('q', 'queue', { queueLimit: 5000, serviceMs: 1 }),
          node('w', 'worker', { capacity: 16, serviceMs: 5 }),
          node('sh', 'shard', {
            shardCount: 4,
            shardCapacity: 4,
            hotKeyFraction: 0,
            serviceMs: 25,
          }),
        ],
        edges: [edge('e1', 'c', 'q'), edge('e2', 'q', 'w'), edge('e3', 'w', 'sh')],
      },
      1,
    );
    step(engine, 5000, 50);
    const util = engine.snapshot().nodes['sh']!.shardUtilization;
    expect(util.filter((u) => u > 0).length).toBe(4);
  });
});
