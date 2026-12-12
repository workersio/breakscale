import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode, Topology } from './types';

/**
 * A node id that is also an Object.prototype name, or a config missing a
 * field the engine reads, must not corrupt a snapshot (#160 BS-H14).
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
const edge = (
  id: string,
  from: string,
  to: string,
  extra: Partial<SimEdge> = {},
): SimEdge => ({
  id,
  from,
  to,
  weight: 1,
  ...extra,
});
function step(eng: Engine, totalMs: number, dt: number): void {
  for (let t = 0; t < totalMs; t += dt) eng.advance(dt);
}

describe('ids and configs that could corrupt a snapshot (BS-H14)', () => {
  it('keeps SimSnapshot.nodes an ordinary object when a node is called __proto__', () => {
    const topo: Topology = {
      nodes: [node('c', 'client'), node('__proto__', 'service')],
      edges: [edge('__proto__', 'c', '__proto__')],
    };
    const eng = new Engine(topo, 1);
    step(eng, 200, 50);
    const nodes = eng.snapshot().nodes;
    expect(Object.getPrototypeOf(nodes)).toBe(Object.prototype);
    expect(Object.keys(nodes).sort()).toEqual(['__proto__', 'c']);
    expect(Object.getOwnPropertyDescriptor(nodes, '__proto__')?.value).toBeDefined();
  });

  it('gives an autoscaler a finite target for a shard with no shardCapacity', () => {
    const shNode = node('sh', 'shard');
    const cfg = { ...shNode.config } as unknown as Record<string, unknown>;
    delete cfg.shardCapacity;
    shNode.config = cfg as unknown as NodeConfig;
    const topo: Topology = {
      nodes: [node('c', 'client'), shNode, node('auto', 'autoscaler')],
      edges: [
        edge('c->sh', 'c', 'sh'),
        edge('auto->sh', 'auto', 'sh', { control: true }),
      ],
    };
    const eng = new Engine(topo, 1);
    step(eng, 1000, 50);
    const target = eng.snapshot().nodes['auto']!.targetInstances;
    expect(Number.isFinite(target)).toBe(true);
  });
});
