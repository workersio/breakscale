import { describe, expect, it } from 'vitest';
import { parseDesignFile } from '../designFile';
import { Engine } from './engine';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode, Topology } from './types';

/**
 * Numbers that arrive from a file, a link or a script are not trusted to be
 * sane. A tiny cycle fired thousands of herd callers in one step, a huge one
 * overflowed the ramp's arithmetic into a NaN percentile, and a huge slow
 * factor made a service time Infinity so a slot never freed (#160 BS-C6).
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

/** Run a topology through the file parser the way an opened design is. */
function opened(topology: Topology): Topology {
  const parsed = parseDesignFile(
    JSON.stringify({ app: 'breakscale', version: 1, topology }),
  );
  return parsed.ok ? parsed.topology : topology;
}

function step(engine: Engine, totalMs: number, dt: number): void {
  for (let t = 0; t < totalMs; t += dt) engine.advance(dt);
}

describe('boundary inputs (#160 BS-C6)', () => {
  it('a vanishing herd cycle does not fire a herd per step', () => {
    const topology = opened({
      nodes: [
        node('c', 'client', {
          rps: 10,
          traffic: 'herd',
          trafficPeriodS: 1e-20,
          herdSize: 2,
        }),
        node('s', 'service'),
      ],
      edges: [edge('e1', 'c', 's')],
    });
    const engine = new Engine(topology, 1);
    engine.advance(1);
    const offered = engine.snapshot().system.totalRequests;
    console.log(`herd 1e-20 s cycle, one 1 ms step: ${offered} requests offered`);
    expect(offered).toBeLessThan(100);
  });

  it('a huge ramp cycle keeps every percentile a number', () => {
    const topology = opened({
      nodes: [
        node('c', 'client', { rps: 100, traffic: 'steady', trafficPeriodS: 1e308 }),
        node('s', 'service'),
      ],
      edges: [edge('e1', 'c', 's')],
    });
    const engine = new Engine(topology, 1);
    engine.advance(50);
    engine.updateNodeConfig('c', { traffic: 'ramp', trafficPeriodS: 1e308 });
    step(engine, 1000, 50);
    const sys = engine.snapshot().system;
    console.log(`ramp 1e308 s cycle: p95=${sys.p95} p99=${sys.p99}`);
    expect(Number.isFinite(sys.p95)).toBe(true);
    expect(Number.isFinite(sys.p99)).toBe(true);
  });

  it.each([1e308, Infinity])(
    'a slow factor of %s does not freeze the slots',
    (factor) => {
      const topology = opened({
        nodes: [
          node('c', 'client', { rps: 50 }),
          node('s', 'service', { capacity: 2, serviceMs: 10 }),
        ],
        edges: [edge('e1', 'c', 's')],
        faults: [
          { atMs: 0, action: 'inject', nodeId: 's', kind: 'slow', opts: { factor } },
        ],
      });
      const engine = new Engine(topology, 1);
      step(engine, 20_000, 100);
      const s = engine.snapshot().nodes['s'];
      console.log(
        `slow ${factor}: completed=${s?.totalCompleted} inFlight=${s?.inFlight} queued=${s?.queued}`,
      );
      // Slowed far past anything the slider offers, a finite service time
      // still ends and the slot frees.
      expect(s?.totalCompleted).toBeGreaterThan(0);
    },
  );

  it('a direct Infinity slow factor is bounded too', () => {
    const engine = new Engine(
      {
        nodes: [
          node('c', 'client', { rps: 50 }),
          node('s', 'service', { capacity: 2, serviceMs: 10 }),
        ],
        edges: [edge('e1', 'c', 's')],
      },
      1,
    );
    engine.injectFailure('s', 'slow', { factor: Infinity });
    step(engine, 20_000, 100);
    expect(engine.snapshot().nodes['s']?.totalCompleted).toBeGreaterThan(0);
  });

  it('NaN and negative cycles leave a client at its steady rate', () => {
    for (const trafficPeriodS of [Number.NaN, -5, 0]) {
      const engine = new Engine(
        {
          nodes: [
            node('c', 'client', { rps: 100, traffic: 'diurnal', trafficPeriodS }),
            node('s', 'service'),
          ],
          edges: [edge('e1', 'c', 's')],
        },
        1,
      );
      step(engine, 1000, 50);
      const sys = engine.snapshot().system;
      expect(Number.isFinite(sys.p95)).toBe(true);
      expect(sys.totalRequests).toBeGreaterThan(50);
      expect(sys.totalRequests).toBeLessThan(200);
    }
  });
});
