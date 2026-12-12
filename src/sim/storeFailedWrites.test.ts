import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { checkReadYourWrites } from './oplog';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode } from './types';

/**
 * A write the store shed or failed never reached it, so it must not show in
 * the search index's write rate, nor make a replica's reads look stale
 * (#160 BS-H15).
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

describe('a search index counts only the writes it took (#160 BS-H15)', () => {
  it('leaves shed writes out of indexWriteRate', () => {
    const engine = new Engine(
      {
        nodes: [
          node('c', 'client', { rps: 200 }),
          node('si', 'searchindex', {
            capacity: 1,
            serviceMs: 50,
            serviceCv: 0,
            queueLimit: 0,
            readFraction: 0.5,
            indexMs: 50,
            indexLagMs: 5000,
          }),
        ],
        edges: [edge('e1', 'c', 'si')],
      },
      1,
    );
    step(engine, 3000, 50);
    const si = engine.snapshot().nodes['si']!;
    expect(si.shedRate).toBeGreaterThan(0);
    // Everything it served that is not a search is a write it took.
    expect(si.indexWriteRate!).toBeLessThanOrEqual(si.throughput);
  });
});

describe('a replica does not show a failed write to its reads (#160 BS-H15)', () => {
  it('reads stay fresh when every write fails', () => {
    const engine = new Engine(
      {
        nodes: [
          node('c', 'client', { rps: 100 }),
          node('rep', 'replica', {
            capacity: 8,
            replicaCount: 2,
            serviceMs: 10,
            serviceCv: 0,
            readFraction: 0.5,
            replicationLagMs: 5000,
            errorRate: 1,
          }),
        ],
        edges: [edge('e1', 'c', 'rep')],
      },
      1,
    );
    engine.startOpLog();
    step(engine, 3000, 50);
    const rep = engine.snapshot().nodes['rep']!;
    expect(rep.totalFailed).toBeGreaterThan(0);
    // A read that lands while a write is still in service is judged against
    // the claim that write made, before it is known to fail: a few reads, not
    // the 5 s lag window after every failed write.
    expect(rep.staleReadRate).toBeLessThan(0.1);
    expect(checkReadYourWrites(engine.readOpLog()!, 0, 3000).count).toBe(0);
  });

  it('still shows a write that succeeded', () => {
    const engine = new Engine(
      {
        nodes: [
          node('c', 'client', { rps: 100 }),
          node('rep', 'replica', {
            capacity: 8,
            replicaCount: 2,
            serviceMs: 10,
            serviceCv: 0,
            readFraction: 0.5,
            replicationLagMs: 5000,
          }),
        ],
        edges: [edge('e1', 'c', 'rep')],
      },
      1,
    );
    step(engine, 3000, 50);
    expect(engine.snapshot().nodes['rep']!.staleReadRate).toBeGreaterThan(0.5);
  });
});
