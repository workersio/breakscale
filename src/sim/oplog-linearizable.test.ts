import { describe, expect, it } from 'vitest';
import { evidenceSentence } from '../components/breakCopy';
import { playBaseline, breakGoals } from './breakit';
import { OpLogRecorder } from './oplog';
import { PRESETS } from './presets';
import type { Topology } from './types';
import { followRequest, verify } from './verify';

const GOAL = { metric: 'nonLinearizable', max: 0 } as const;
const names = { node: (id: string) => id, edge: (id: string) => id };

function replicas(config: Record<string, number>): Topology {
  const p = PRESETS.find((x) => x.id === 'read-replicas');
  if (!p) throw new Error('no read-replicas preset');
  const t = structuredClone(p.topology);
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.kind === 'replica' ? { ...n, config: { ...n.config, ...config } } : n,
    ),
  };
}

describe('the value a read saw', () => {
  it('is the write visible latest at or before the read, and 0 before any', () => {
    const rec = new OpLogRecorder({}, 1);
    for (const rid of [1, 2, 3, 4, 5]) rec.invoke(0, rid, 'c', 7);
    rec.access(10, 1, 'db', 7, false);
    rec.access(20, 2, 'db', 7, true);
    rec.access(50, 3, 'db', 7, true);
    rec.access(20, 4, 'db', 7, false);
    rec.access(60, 5, 'db', 7, false);
    // Another key and another store are their own registers.
    rec.invoke(0, 6, 'c', 8);
    rec.access(60, 6, 'db', 8, false);
    rec.access(60, 6, 'other', 7, false);
    expect(Array.from(rec.read().accesses.saw)).toEqual([0, 2, 3, 2, 3, 0, 0]);
  });
});

describe('verify: nonLinearizable', () => {
  it('is offered where reads trail writes, and names the write it missed', () => {
    const t = replicas({});
    expect(breakGoals(t).some((x) => x.goal.metric === 'nonLinearizable')).toBe(true);
    const v = verify(t, GOAL);
    if (v.status !== 'alreadyBroken') throw new Error(`got ${v.status}`);
    const first = v.first;
    if (first?.check !== 'linearizable' || first.missed === null || !v.replay) {
      throw new Error('expected an old read with the write it missed');
    }
    expect(first.missed.answeredMs).toBeLessThan(first.invokedMs);
    expect(evidenceSentence(first, names)).toBe(
      `client was told its write to k${first.key} was saved at ${(first.missed.answeredMs / 1000).toFixed(2)}s, then read k${first.key} at ${(first.invokedMs / 1000).toFixed(2)}s and got an older value.`,
    );
    // Both requests can be followed.
    for (const rid of [first.rid, first.missed.rid]) {
      expect(followRequest(v.replay, rid)?.events.length).toBeGreaterThan(0);
    }
  });

  it('holds when reads wait for the write to show', () => {
    const it = playBaseline(replicas({ freshReads: 1 }), GOAL);
    for (;;) {
      const step = it.next();
      if (!step.done) continue;
      expect(step.value.runs.map((r) => r.actual)).toEqual([0, 0, 0]);
      break;
    }
  });

  it('holds for a single store behind retries and timeouts', () => {
    const t = replicas({ replicaCount: 1, replicationLagMs: 0 });
    const api = t.nodes.find((n) => n.id === 'api');
    if (!api) throw new Error('no api');
    api.config = { ...api.config, retries: 2, timeoutMs: 50, errorRate: 0.15 };
    const v = verify(t, GOAL, { budget: 60 });
    expect(v.status).not.toBe('alreadyBroken');
    expect(v.status).not.toBe('broken');
  });
});
