import { describe, expect, it } from 'vitest';
import { applyLoad } from './challenge';
import { CHALLENGES } from './challenges';
import { judge, slotBudget, slotsOf, startDesign } from './judge';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode } from './types';

/**
 * A lambda's real slot count is its concurrency limit, not `capacity`, so a
 * wide one cannot slip past a brief's slot budget (#160 BS-H13).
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

describe('a lambda spends its concurrency limit as slots (BS-H13)', () => {
  it('counts maxConcurrency, not capacity', () => {
    const lam = node('lam', 'lambda', { capacity: 1, maxConcurrency: 500 });
    expect(slotsOf(lam)).toBe(500);
    expect(slotsOf(node('lam', 'lambda', { capacity: 9, maxConcurrency: 12 }))).toBe(
      12,
    );
    expect(slotsOf(node('lam', 'lambda'))).toBe(40);
  });

  it('does not pass nothing-looks-busy by adding a 500-wide lambda', () => {
    const ch = CHALLENGES.find((c) => c.id === 'nothing-looks-busy')!;
    const cheat = applyLoad(structuredClone(startDesign(ch)), ch.loadRps);
    cheat.nodes.push(
      node('lb', 'lb', { capacity: 1, serviceMs: 0.5, serviceCv: 0, queueLimit: 64 }),
      node('lam', 'lambda', {
        capacity: 1,
        maxConcurrency: 500,
        serviceMs: 1,
        serviceCv: 0,
        coldStartMs: 0,
        keepWarmMs: 60_000,
      }),
    );
    cheat.edges = [
      edge('client->lb', 'client', 'lb'),
      edge('lb->api', 'lb', 'api'),
      edge('lb->lam', 'lb', 'lam', { weight: 10 }),
      edge('api->db', 'api', 'db'),
      edge('lam->db', 'lam', 'db'),
    ];
    const use = slotBudget(ch, cheat);
    expect(use!.used).toBeGreaterThan(use!.allowed);
    expect(judge(ch, cheat).status).not.toBe('passed');
  });
});
