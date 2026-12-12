import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { checkAtMostOnce } from './oplog';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode } from './types';

/**
 * A node that honours idempotency keys charges once, and a downstream that
 * fails afterwards used to make it forget the key, so the retry charged
 * again (#160 BS-04).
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

function run(errorRate: number, idempotencyKeys: number) {
  const engine = new Engine(
    {
      nodes: [
        node('c', 'client', { rps: 30, timeoutMs: 80, retries: 2 }),
        node('pay', 'service', {
          capacity: 16,
          serviceMs: 10,
          serviceCv: 0,
          chargeable: 1,
          idempotencyKeys,
        }),
        node('ledger', 'db', { capacity: 16, serviceMs: 10, serviceCv: 0, errorRate }),
      ],
      edges: [edge('e1', 'c', 'pay'), edge('e2', 'pay', 'ledger')],
    },
    1011,
  );
  engine.startOpLog({ follow: 'none' });
  engine.cutReplies('e1');
  engine.duplicateEdge('e1', 0.5);
  step(engine, 400);
  engine.restoreReplies('e1');
  step(engine, 400);
  return checkAtMostOnce(engine.readOpLog()!, 0, 1000);
}

describe('idempotency keys hold when the downstream fails (#160 BS-04)', () => {
  it('charges each request once although the ledger fails', () => {
    const failing = run(0.8, 1);
    expect(failing.checked).toBeGreaterThan(0);
    expect(failing.count).toBe(0);
  });

  it('still double-charges without keys, so the check is not vacuous', () => {
    expect(run(0.8, 0).count).toBeGreaterThan(0);
  });
});
