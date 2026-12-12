import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { BUFFER_LANDED, COPY_CACHE } from './oplog';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode } from './types';

/**
 * A write-behind flush that times out at the cache can still land at the
 * store. The operation log counted it as landed and the run tally did not
 * (#160 BS-H11).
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

function run(retries: number) {
  const engine = new Engine(
    {
      nodes: [
        node('client', 'client', { rps: 20, timeoutMs: 0, retries: 0 }),
        node('wb', 'writebehind', {
          capacity: 8,
          queueLimit: 16,
          serviceMs: 0,
          serviceCv: 0,
          flushDelayMs: 0,
          timeoutMs: 30,
          retries,
        }),
        node('db', 'db', {
          capacity: 16,
          serviceMs: 100,
          serviceCv: 0,
          readFraction: 0,
        }),
      ],
      edges: [edge('e1', 'client', 'wb'), edge('e2', 'wb', 'db')],
    },
    1,
  );
  engine.startTally();
  engine.startOpLog();
  step(engine, 300);
  engine.updateNodeConfig('client', { rps: 0 });
  step(engine, 900);
  const tally = engine.readTally()!;
  const log = engine.readOpLog()!;
  let cacheLanded = 0;
  for (let i = 0; i < log.buffers.rid.length; i++) {
    if (log.buffers.copy[i] === COPY_CACHE && log.buffers.state[i] === BUFFER_LANDED) {
      cacheLanded++;
    }
  }
  return { acked: tally.writesAcked, landed: tally.writesLanded, cacheLanded };
}

describe('write-behind tally agrees with the log after a flush timeout (#160 BS-H11)', () => {
  it('counts a write that landed after the cache stopped waiting', () => {
    const r = run(0);
    expect(r.cacheLanded).toBeGreaterThan(0);
    expect(r.landed).toBe(r.cacheLanded);
  });

  it('counts a write once when a retry and the first try both land', () => {
    const r = run(2);
    expect(r.cacheLanded).toBeGreaterThan(0);
    expect(r.landed).toBe(r.cacheLanded);
    expect(r.landed).toBeLessThanOrEqual(r.acked);
  });
});
