import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, NodeStats, SimNode, Topology } from './types';

/**
 * How fast each reader of a stream can go.
 *
 * A group takes one message per partition at a time, so its ceiling is the
 * partitions over how long one delivery is out. The broker publishes, per
 * group, the share of partitions with a delivery out and the deliveries
 * finished per second; their ratio is that ceiling, measured.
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

/** A client writing to a 4-partition log read by one 50ms reader, or two. */
function stream(
  rps: number,
  opts: { partitions?: number; instances?: number; second?: boolean } = {},
): Topology {
  const reader = (id: string, serviceMs: number) =>
    node(id, 'service', {
      capacity: 64,
      instances: opts.instances ?? 1,
      serviceMs,
      serviceCv: 0,
      queueLimit: 64,
    });
  const nodes = [
    node('client', 'client', { rps }),
    node('log', 'streambroker', {
      serviceMs: 1,
      partitions: opts.partitions ?? 4,
      queueLimit: 100_000,
    }),
    reader('slow', 50),
  ];
  const edges = [
    { id: 'client->log', from: 'client', to: 'log', weight: 1 },
    { id: 'log->slow', from: 'log', to: 'slow', weight: 1 },
  ];
  if (opts.second) {
    nodes.push(reader('fast', 5));
    edges.push({ id: 'log->fast', from: 'log', to: 'fast', weight: 1 });
  }
  return { nodes, edges };
}

/** The log's stats after `ms`, read once at the end or after every step too. */
function logAfter(t: Topology, ms: number, readEveryStep = false): NodeStats {
  const engine = new Engine(t, 1);
  while (engine.now < ms - 1e-9) {
    engine.advance(100);
    if (readEveryStep) engine.snapshot();
  }
  const s = engine.snapshot().nodes['log'];
  if (!s) throw new Error('no log');
  return s;
}

/** The most one group can take with every partition busy, per second. */
function ceiling(s: NodeStats, group: number): number {
  const busy = s.partitionsBusyByGroup?.[group] ?? 0;
  return busy > 0 ? (s.deliveryRateByGroup?.[group] ?? 0) / busy : 0;
}

describe('a stream reader group', () => {
  it('is as fast as its partitions over one delivery, whatever the load', () => {
    // 4 partitions, each delivery out for 50ms: 80 a second at most.
    for (const rps of [40, 160]) {
      const s = logAfter(stream(rps), 20_000);
      expect(ceiling(s, 0)).toBeGreaterThan(76);
      expect(ceiling(s, 0)).toBeLessThan(84);
    }
  });

  it('has every partition busy once more arrives than that', () => {
    const under = logAfter(stream(40), 20_000);
    expect(under.partitionsBusyByGroup?.[0]).toBeGreaterThan(0.35);
    expect(under.partitionsBusyByGroup?.[0]).toBeLessThan(0.65);

    const over = logAfter(stream(160), 20_000);
    expect(over.partitionsBusyByGroup?.[0]).toBeGreaterThan(0.99);
    expect(over.deliveryRateByGroup?.[0]).toBeGreaterThan(76);
    expect(over.deliveryRateByGroup?.[0]).toBeLessThan(84);
    expect(over.consumerLagByGroup?.[0]).toBeGreaterThan(1000);
  });

  it('is not made faster by more readers, and is by more partitions', () => {
    const base = ceiling(logAfter(stream(160), 20_000), 0);
    const readers = ceiling(logAfter(stream(160, { instances: 8 }), 20_000), 0);
    const partitions = ceiling(logAfter(stream(160, { partitions: 8 }), 20_000), 0);
    expect(readers).toBeCloseTo(base, 6);
    expect(partitions / base).toBeGreaterThan(1.9);
    expect(partitions / base).toBeLessThan(2.1);
  });

  it('is measured for each group on its own', () => {
    const s = logAfter(stream(60, { second: true }), 20_000);
    expect(s.partitionsBusyByGroup).toHaveLength(2);
    expect(s.deliveryRateByGroup).toHaveLength(2);
    // Both read every message; the fast one holds a partition a tenth as long.
    expect(ceiling(s, 1) / ceiling(s, 0)).toBeGreaterThan(9);
    expect(ceiling(s, 1) / ceiling(s, 0)).toBeLessThan(11);
  });

  it('reads the same however often it is read', () => {
    const t = stream(160, { second: true });
    const once = logAfter(t, 7_000);
    const often = logAfter(t, 7_000, true);
    for (let g = 0; g < 2; g++) {
      expect(often.partitionsBusyByGroup?.[g]).toBeCloseTo(
        once.partitionsBusyByGroup?.[g] ?? NaN,
        9,
      );
      expect(often.deliveryRateByGroup?.[g]).toBeCloseTo(
        once.deliveryRateByGroup?.[g] ?? NaN,
        9,
      );
    }
    expect(often.consumerLagByGroup).toEqual(once.consumerLagByGroup);
  });
});
