import { describe, expect, it } from 'vitest';
import { BREAK_END_MS, BREAK_FRAME_MS, BREAK_WARMUP_MS } from './breakit';
import { Engine } from './engine';
import { checkLinearizable } from './linearizability';
import { PRESETS } from './presets';
import type { Topology } from './types';

/**
 * The linearizability check on whole engine runs: two clients reading and
 * writing the same keys of one store.
 */

function store(config: Record<string, number>): Topology {
  const p = PRESETS.find((x) => x.id === 'read-replicas');
  if (!p) throw new Error('no read-replicas preset');
  const t = structuredClone(p.topology);
  const client = t.nodes.find((n) => n.id === 'client');
  if (!client) throw new Error('no client');
  return {
    ...t,
    nodes: [
      ...t.nodes.map((n) =>
        n.id === 'client'
          ? { ...n, label: 'Client A', config: { ...n.config, rps: 100 } }
          : n.kind === 'replica'
            ? { ...n, config: { ...n.config, ...config } }
            : n,
      ),
      {
        ...client,
        id: 'client-b',
        label: 'Client B',
        y: client.y + 120,
        config: { ...client.config, rps: 100 },
      },
    ],
    edges: [...t.edges, { id: 'b-api', from: 'client-b', to: 'api', weight: 1 }],
  };
}

function run(t: Topology, seed: number) {
  const engine = new Engine(t, seed);
  engine.startOpLog();
  for (let at = 0; at < BREAK_END_MS + 2000; at += BREAK_FRAME_MS) {
    engine.advance(BREAK_FRAME_MS);
  }
  const log = engine.readOpLog();
  if (log === null) throw new Error('no log');
  return { log, found: checkLinearizable(log, BREAK_WARMUP_MS, BREAK_END_MS) };
}

const SEEDS = [1, 2, 3, 4, 5];

describe('linearizability on a run', () => {
  it('one store with no lag is linearizable for two clients', () => {
    for (const seed of SEEDS) {
      const { found } = run(store({ replicaCount: 1, replicationLagMs: 0 }), seed);
      expect(found.checked).toBeGreaterThan(1000);
      expect(found.count).toBe(0);
    }
  });

  it('a replica set with lag serves the other client an old value', () => {
    for (const seed of SEEDS) {
      const { found } = run(store({ replicationLagMs: 60 }), seed);
      expect(found.count).toBeGreaterThan(0);
      const v = found.violations[0];
      expect(v.missed).not.toBeNull();
      expect(v.missed?.answeredMs).toBeLessThan(v.invokedMs);
      expect(v.missed?.rid).toBeGreaterThan(v.sawRid);
    }
  });

  it('the same replica set holds when reads wait for the write to show', () => {
    for (const seed of SEEDS) {
      const { found } = run(store({ replicationLagMs: 60, freshReads: 1 }), seed);
      expect(found.checked).toBeGreaterThan(1000);
      expect(found.count).toBe(0);
    }
  });

  // A timed-out call is delivered again while the first try is still at the
  // store, and each delivery picks read or write for itself, so one call can
  // be both. Those calls are left out; the rest must still hold.
  it.each([
    { timeoutMs: 50, floor: 0 },
    { timeoutMs: 500, floor: 300 },
  ])('a single store behind retries, timeout $timeoutMs ms, is linearizable', (c) => {
    let checked = 0;
    for (const seed of SEEDS) {
      const t = store({ replicaCount: 1, replicationLagMs: 0 });
      const api = t.nodes.find((n) => n.id === 'api');
      if (!api) throw new Error('no api');
      api.config = {
        ...api.config,
        retries: 2,
        timeoutMs: c.timeoutMs,
        errorRate: 0.15,
      };
      const { found } = run(t, seed);
      expect(found.count).toBe(0);
      checked += found.checked;
    }
    expect(checked).toBeGreaterThanOrEqual(c.floor);
  });
});
