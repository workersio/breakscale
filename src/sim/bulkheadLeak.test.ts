import { describe, expect, it } from 'vitest';
import { Engine, MAX_HOP_DEPTH } from './engine';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode } from './types';

/**
 * A bulkhead takes a pool slot when it admits a call and used to give it back
 * only when the downstream call answered. A call that ended some other way
 * (the node crashed under it, its own error roll failed it, the hop ceiling
 * stopped it) kept the slot for good, so the pool shrank until nothing got
 * through even after traffic stopped and the fault cleared (#160 BS-02).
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

function pool(engine: Engine, bulkhead: string, down: string) {
  const s = engine.snapshot().nodes;
  return {
    inFlight: s[bulkhead]?.bulkheadInFlight,
    waiting: s[bulkhead]?.bulkheadWaiting,
    downInFlight: s[down]?.inFlight,
    downCompleted: s[down]?.totalCompleted,
  };
}

describe('a bulkhead gives its slot back on every exit (#160 BS-02)', () => {
  it('wait mode, after a crash and a heal', () => {
    const engine = new Engine(
      {
        nodes: [
          node('c', 'client', { rps: 80, timeoutMs: 0, retries: 0 }),
          node('bh', 'bulkhead', {
            bulkheadMax: 2,
            bulkheadMode: 'wait',
            acquireQueueMax: 10,
            acquireTimeoutMs: 500,
          }),
          node('svc', 'service', { capacity: 4, serviceMs: 50, serviceCv: 0 }),
        ],
        edges: [edge('e1', 'c', 'bh'), edge('e2', 'bh', 'svc')],
      },
      304,
    );
    step(engine, 120);
    engine.injectFailure('bh', 'crash');
    step(engine, 150);
    engine.clearFailure('bh');
    engine.updateNodeConfig('c', { rps: 0 });
    step(engine, 1000);
    const p = pool(engine, 'bh', 'svc');
    console.log(`crash+heal ${JSON.stringify(p)}`);
    expect(p.inFlight).toBe(0);
  });

  it('reject mode, after a local error fault clears', () => {
    const engine = new Engine(
      {
        nodes: [
          node('c', 'client', { rps: 80, timeoutMs: 500, retries: 0 }),
          node('bh', 'bulkhead', { bulkheadMax: 2, bulkheadMode: 'reject' }),
          node('svc', 'service', { capacity: 4, serviceMs: 20, serviceCv: 0 }),
        ],
        edges: [edge('e1', 'c', 'bh'), edge('e2', 'bh', 'svc')],
      },
      7,
    );
    engine.injectFailure('bh', 'errors', { rate: 1.0 });
    step(engine, 100);
    engine.clearFailure('bh');
    step(engine, 200);
    engine.updateNodeConfig('c', { rps: 0 });
    step(engine, 500);
    const p = pool(engine, 'bh', 'svc');
    console.log(`local errors ${JSON.stringify(p)}`);
    expect(p.inFlight).toBe(0);
    // And the pool still lets traffic through once it is back.
    expect(p.downCompleted).toBeGreaterThan(0);
  });

  it('reject mode, at the hop ceiling', () => {
    const nodes: SimNode[] = [
      node('c', 'client', { rps: 50, timeoutMs: 500, retries: 0 }),
    ];
    const edges: SimEdge[] = [];
    for (let i = 0; i < MAX_HOP_DEPTH - 1; i++) {
      nodes.push(
        node(`s${i}`, 'service', { capacity: 32, serviceMs: 1, serviceCv: 0 }),
      );
      edges.push(edge(`h${i}`, i === 0 ? 'c' : `s${i - 1}`, `s${i}`));
    }
    nodes.push(node('bh', 'bulkhead', { bulkheadMax: 2, bulkheadMode: 'reject' }));
    nodes.push(node('leaf', 'service', { capacity: 32, serviceMs: 1, serviceCv: 0 }));
    edges.push(
      edge('h_bh', `s${MAX_HOP_DEPTH - 2}`, 'bh'),
      edge('h_leaf', 'bh', 'leaf'),
    );
    const engine = new Engine({ nodes, edges }, 1);
    step(engine, 200);
    engine.updateNodeConfig('c', { rps: 0 });
    step(engine, 500);
    const p = pool(engine, 'bh', 'leaf');
    console.log(`hop ceiling ${JSON.stringify(p)}`);
    expect(p.inFlight).toBe(0);
  });

  it('a healthy bulkhead still counts calls in flight while they run', () => {
    const engine = new Engine(
      {
        nodes: [
          node('c', 'client', { rps: 200, timeoutMs: 0, retries: 0 }),
          node('bh', 'bulkhead', { bulkheadMax: 3, bulkheadMode: 'reject' }),
          node('svc', 'service', { capacity: 8, serviceMs: 100, serviceCv: 0 }),
        ],
        edges: [edge('e1', 'c', 'bh'), edge('e2', 'bh', 'svc')],
      },
      5,
    );
    step(engine, 500);
    const busy = engine.snapshot().nodes['bh']?.bulkheadInFlight ?? 0;
    expect(busy).toBeGreaterThan(0);
    expect(busy).toBeLessThanOrEqual(3);
  });
});
