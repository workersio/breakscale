import { describe, expect, it } from 'vitest';
import { Engine, MAX_LIVE_REQUESTS } from './engine';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode } from './types';

/**
 * The live-request ceiling guards the engine's memory. Fan-out children were
 * created without asking it, so two stages of fan-out went past it (#160 BS-H7).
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

describe('fan-out and the live-request ceiling (BS-H7)', () => {
  it('two stages of fan-out stay within MAX_LIVE_REQUESTS', () => {
    const nodes: SimNode[] = [
      node('c', 'client', { rps: 1000, timeoutMs: 0 }),
      node('s0', 'service', { capacity: 5000, serviceMs: 5, serviceCv: 0 }),
    ];
    const edges: SimEdge[] = [edge('c->s0', 'c', 's0')];
    for (let i = 0; i < 50; i++) {
      nodes.push(
        node(`m${i}`, 'service', { capacity: 5000, serviceMs: 5, serviceCv: 0 }),
      );
      edges.push(edge(`s0->m${i}`, 's0', `m${i}`));
    }
    for (let j = 0; j < 50; j++) {
      nodes.push(
        node(`b${j}`, 'service', {
          capacity: 1,
          serviceMs: 100_000,
          serviceCv: 0,
          queueLimit: 20_000,
        }),
      );
      for (let i = 0; i < 50; i++) edges.push(edge(`m${i}->b${j}`, `m${i}`, `b${j}`));
    }
    const eng = new Engine({ nodes, edges }, 1);
    for (let t = 0; t < 120; t += 10) eng.advance(10);
    const snap = eng.snapshot();
    let leafLive = 0;
    for (let j = 0; j < 50; j++) {
      const st = snap.nodes[`b${j}`]!;
      leafLive += st.inFlight + st.queued;
    }
    expect(leafLive).toBeLessThanOrEqual(MAX_LIVE_REQUESTS);
  });
});
