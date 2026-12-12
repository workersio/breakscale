import { describe, expect, it } from 'vitest';
import { PRESETS, defaultConfig } from './presets';
import type { NodeKind, SimEdge, SimNode, Topology } from './types';
import { verify } from './verify';

const node = (
  id: string,
  kind: NodeKind,
  config: Partial<SimNode['config']> = {},
): SimNode => ({
  id,
  kind,
  label: id,
  x: 0,
  y: 0,
  config: { ...defaultConfig(kind), ...config },
});

const edge = (id: string, from: string, to: string): SimEdge => ({
  id,
  from,
  to,
  weight: 1,
});

describe('BS-11: small verify() budgets', () => {
  const single = PRESETS.find((p) => p.id === 'single-server')!.topology;
  it.each([1, 2])('budget %i tries at least one schedule', (budget) => {
    const v = verify(single, { metric: 'errorRate', max: 1 }, { budget });
    if (v.status === 'held') expect(v.tried).toBeGreaterThan(0);
    else expect(v.status).toBe('broken');
  });

  it('alreadyBroken.measured cites a seed that missed the goal', () => {
    const design: Topology = {
      nodes: [
        node('c', 'client', {
          rps: 15,
          timeoutMs: 5000,
          traffic: 'diurnal',
          trafficPeriodS: 60,
        }),
        node('s', 'service', {
          capacity: 32,
          serviceMs: 350,
          serviceCv: 0.1,
          errorRate: 0.05,
        }),
      ],
      edges: [edge('c->s', 'c', 's')],
    };
    const v = verify(design, { metric: 'errorRate', max: 5 }, { seed: 83, budget: 0 });
    expect(v.status).toBe('alreadyBroken');
    if (v.status !== 'alreadyBroken') return;
    expect(v.runs.some((r) => r.outcome !== 'passed')).toBe(true);
    expect(v.measured.outcome).not.toBe('passed');
  });
});
