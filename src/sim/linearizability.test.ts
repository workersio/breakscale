import { describe, expect, it } from 'vitest';
import { checkRegister, type RegOp } from './linearizability';

/* ------------------------------------------------------------------ *
 * The oracle: try every order. A history is linearizable when some
 * subset of its indefinite writes took effect and some order of the
 * operations that took effect respects who finished before whom and gives
 * every read the latest write before it. Slow, and obviously right.
 * ------------------------------------------------------------------ */

const endOf = (o: RegOp) => (o.write && o.fate === 'indefinite' ? Infinity : o.end);

function bruteForce(ops: readonly RegOp[]): boolean {
  const indefinite = ops.filter((o) => o.write && o.fate === 'indefinite');
  for (let mask = 0; mask < 1 << indefinite.length; mask++) {
    const took = new Set(indefinite.filter((_, i) => mask & (1 << i)));
    const live = ops.filter(
      (o) => !o.write || o.fate === 'ok' || (o.fate === 'indefinite' && took.has(o)),
    );
    if (orderExists(live)) return true;
  }
  return false;
}

function orderExists(live: readonly RegOp[]): boolean {
  const n = live.length;
  const placed = new Array<boolean>(n).fill(false);
  const go = (left: number, value: number): boolean => {
    if (left === 0) return true;
    for (let i = 0; i < n; i++) {
      if (placed[i]) continue;
      // Not before an unplaced operation that finished before it began.
      let blocked = false;
      for (let j = 0; j < n && !blocked; j++) {
        blocked = j !== i && !placed[j] && endOf(live[j]) < live[i].start;
      }
      if (blocked) continue;
      const o = live[i];
      if (!o.write && o.saw !== value) continue;
      placed[i] = true;
      const ok = go(left - 1, o.write ? o.id : value);
      placed[i] = false;
      if (ok) return true;
    }
    return false;
  };
  return go(n, 0);
}

/* ---------------- a seeded history generator ---------------- */

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function history(seed: number): RegOp[] {
  const r = rng(seed);
  const int = (n: number) => Math.floor(r() * n);
  const n = 2 + int(6);
  const ops: RegOp[] = [];
  const plausible = r() < 0.6;
  // Where each operation takes effect, for a plausible history.
  const points: number[] = [];
  let nextId = 1;
  for (let i = 0; i < n; i++) {
    const write = r() < 0.45;
    const p = int(24);
    const start = plausible ? p - int(6) : int(24);
    const end = plausible ? p + int(6) : start + int(9);
    const roll = r();
    ops.push({
      id: write ? nextId++ : 1000 + i,
      write,
      start,
      end,
      fate: !write ? 'ok' : roll < 0.7 ? 'ok' : roll < 0.9 ? 'indefinite' : 'failed',
      saw: 0,
    });
    points.push(p);
  }
  const writes = ops.filter((o) => o.write);
  for (let i = 0; i < n; i++) {
    const o = ops[i];
    if (o.write) continue;
    if (plausible) {
      // The newest write that took effect before this read's point.
      let best: RegOp | null = null;
      for (let j = 0; j < n; j++) {
        const w = ops[j];
        if (!w.write || w.fate === 'failed') continue;
        if (points[j] > points[i] || (points[j] === points[i] && j > i)) continue;
        if (best === null || points[j] >= points[ops.indexOf(best)]) best = w;
      }
      o.saw = best?.id ?? 0;
      // Now and then a read gets something it should not.
      if (r() < 0.2)
        o.saw = writes.length > 0 && r() < 0.8 ? writes[int(writes.length)].id : 0;
    } else {
      o.saw = writes.length > 0 && r() < 0.8 ? writes[int(writes.length)].id : 0;
    }
  }
  return ops;
}

describe('the checker agrees with trying every order', () => {
  it('on 20,000 seeded random histories of 2 to 7 operations', () => {
    let linearizable = 0;
    let disagreements = 0;
    let witnessErrors = 0;
    let first = '';
    const N = 20000;
    for (let seed = 1; seed <= N; seed++) {
      const ops = history(seed);
      const result = checkRegister(ops);
      const fast = result.linearizable;
      const slow = bruteForce(ops);
      // A witness names a read that began after what it missed answered.
      for (const found of result.witnesses) {
        if (found.missed !== null && !(endOf(found.missed) < found.read.start)) {
          witnessErrors++;
        }
      }
      if (slow) linearizable++;
      if (fast !== slow) {
        disagreements++;
        if (first === '') first = `seed ${seed}: fast ${fast}, brute ${slow}`;
      }
    }
    // Both kinds of history are well represented, or the test proves little.
    expect(linearizable).toBeGreaterThan(N * 0.15);
    expect(linearizable).toBeLessThan(N * 0.85);
    expect(first).toBe('');
    expect(disagreements).toBe(0);
    expect(witnessErrors).toBe(0);
  });
});

/* ---------------- hand-written cases ---------------- */

const w = (
  id: number,
  start: number,
  end: number,
  fate: RegOp['fate'] = 'ok',
): RegOp => ({
  id,
  write: true,
  start,
  end,
  fate,
  saw: id,
});
const rd = (id: number, start: number, end: number, saw: number): RegOp => ({
  id,
  write: false,
  start,
  end,
  fate: 'ok',
  saw,
});

describe('the cases', () => {
  const both = (ops: RegOp[]) => {
    const fast = checkRegister(ops).linearizable;
    expect(fast).toBe(bruteForce(ops));
    return fast;
  };

  it('a read of the initial value is fine', () => {
    expect(both([rd(10, 0, 5, 0)])).toBe(true);
  });

  it('a read concurrent with a write may return either value', () => {
    expect(both([w(1, 0, 10), rd(10, 2, 8, 0)])).toBe(true);
    expect(both([w(1, 0, 10), rd(10, 2, 8, 1)])).toBe(true);
  });

  it('a read after a confirmed write that returns the old value is a violation', () => {
    const ops = [w(1, 0, 5), rd(10, 6, 8, 0)];
    expect(both(ops)).toBe(false);
    const found = checkRegister(ops).witnesses[0];
    expect(found.read.id).toBe(10);
    expect(found.missed?.id).toBe(1);
  });

  it('a read that returns one write after a newer one was confirmed is a violation', () => {
    const ops = [w(1, 0, 2), w(2, 3, 5), rd(10, 6, 8, 1)];
    expect(both(ops)).toBe(false);
    const found = checkRegister(ops).witnesses[0];
    expect(found.read.id).toBe(10);
    expect(found.missed?.id).toBe(2);
  });

  it('a timed-out write that a read saw counts, and then a later read must agree', () => {
    const late = w(1, 0, 0, 'indefinite');
    expect(both([late, rd(10, 5, 6, 1)])).toBe(true);
    // Seen at 6, so the value is in place: the old value afterwards is stale.
    expect(both([late, rd(10, 5, 6, 1), rd(11, 7, 8, 0)])).toBe(false);
    expect(both([late, rd(10, 5, 6, 1), rd(11, 7, 8, 1)])).toBe(true);
  });

  it('a timed-out write that nobody saw is dropped', () => {
    const lost = w(1, 0, 0, 'indefinite');
    expect(both([lost, rd(10, 5, 6, 0), rd(11, 20, 21, 0)])).toBe(true);
  });

  it('a write that failed before reaching a store but was seen is a violation', () => {
    const never = w(1, 0, 3, 'failed');
    expect(both([never, rd(10, 5, 6, 1)])).toBe(false);
    expect(checkRegister([never, rd(10, 5, 6, 1)]).witnesses[0].missed).toBeNull();
  });

  it('a read of a write that had not begun yet is a violation', () => {
    expect(both([rd(10, 0, 2, 1), w(1, 5, 9)])).toBe(false);
  });

  it('a read of a value nobody wrote is a violation', () => {
    expect(both([rd(10, 0, 2, 77)])).toBe(false);
  });

  it('two reads that disagree about order after both were answered are a violation', () => {
    // r1 saw the new value and finished; r2 began after and saw the old one.
    const ops = [w(1, 0, 20), rd(10, 1, 3, 1), rd(11, 5, 7, 0)];
    expect(both(ops)).toBe(false);
    expect(checkRegister(ops).witnesses[0].missed?.write).toBe(false);
  });

  it('operations that touch at one instant are concurrent', () => {
    expect(both([w(1, 0, 5), rd(10, 5, 8, 0)])).toBe(true);
  });
});

describe('which read a witness names', () => {
  // Two overlapping writes; the store ordered 3530 before 3528. A read of
  // 3530 began after 3528 was confirmed, a violation. A later read of 3528
  // is the newest value the store has and must not be the one blamed.
  const w = (id: number, start: number, end: number, rank: number): RegOp => ({
    id,
    write: true,
    start,
    end,
    fate: 'ok',
    saw: id,
    rank,
  });
  const r = (id: number, start: number, end: number, saw: number): RegOp => ({
    id,
    write: false,
    start,
    end,
    fate: 'ok',
    saw,
  });
  const history = [
    w(3528, 17997.7, 18029.3, 18089.3),
    w(3530, 18006.5, 18024.6, 18084.6),
    r(3549, 18078.3, 18095.3, 3530),
    r(3799, 19450, 19460, 3528),
  ];

  it('names the read of the value the store ordered first', () => {
    const res = checkRegister(history);
    expect(res.linearizable).toBe(false);
    expect(res.witnesses.map((x) => x.read.id)).toEqual([3549]);
    expect(res.witnesses[0].missed?.id).toBe(3528);
  });
});
