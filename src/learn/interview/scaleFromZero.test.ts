import { describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import type { SimSnapshot, Topology } from '../../sim/types';
import { findBottleneck } from '../bottleneck';
import { probeValue } from '../exampleTask';
import { oldReadMarks } from './learnMarks';
import { oldReadsFound } from './oldReads';
import {
  acted,
  advanceSession,
  applyChange,
  asked,
  choose,
  designAt,
  enter,
  type Session,
} from './session';
import { SCALE_FROM_ZERO as Q } from './scaleFromZero';

/* ------------------------------------------------------------------ *
 * The lessons, run on the real engine, driven the way a student would
 * (see lessons.test.ts for the same harness on the URL shortener).
 * ------------------------------------------------------------------ */

const SEEDS = [1, 2, 3, 4, 5];
const THINK_MS = 4000;
const FRAME_MS = 16;

interface Run {
  readonly session: Session;
  readonly snap: SimSnapshot;
  readonly topology: Topology;
  readonly engine: Engine;
  readonly tookMs: number;
}

function runFor(engine: Engine, ms: number): void {
  for (let t = 0; t < ms; t += FRAME_MS) engine.advance(FRAME_MS);
}

function drive(
  i: number,
  seed: number,
  opts: { whatIf?: boolean; thinkMs?: number } = {},
): Run {
  const step = Q.steps[i]!;
  let topology = designAt(Q, i);
  let engine = new Engine(topology, seed);
  let s = enter(Q, i);
  for (let at = 0; at < (opts.thinkMs ?? THINK_MS); at += 100) {
    runFor(engine, 100);
    s = advanceSession(s, step, topology, engine.snapshot());
  }
  if (s.phase === 'predict') s = choose(s, step.predict!.answer);
  if (step.act) {
    const c = step.act.change;
    topology = applyChange(topology, c);
    if (c.kind === 'config') engine.updateNodeConfig(c.node, c.patch);
    else engine = new Engine(topology, seed);
    s = acted(s);
  }
  let snap = engine.snapshot();
  let waited = 0;
  while (s.phase === 'watch' && waited < 90_000) {
    runFor(engine, 100);
    waited += 100;
    snap = engine.snapshot();
    s = advanceSession(s, step, topology, snap);
  }
  expect(s.phase, `step ${i} seed ${seed} never ticked`).toBe('why');
  const done: Run = { session: s, snap, topology, engine, tookMs: waited };
  if (!opts.whatIf) return done;

  const w = step.whatIf!;
  if (w.patch) {
    engine.updateNodeConfig(w.node, w.patch);
    topology = applyChange(topology, { kind: 'config', node: w.node, patch: w.patch });
  } else engine.recordFailure(w.node, w.fault!, w.opts);
  s = asked(s);
  waited = 0;
  while (s.phase === 'ask' && waited < 90_000) {
    runFor(engine, 100);
    waited += 100;
    snap = engine.snapshot();
    s = advanceSession(s, step, topology, snap);
  }
  expect(s.phase, `what-if ${i} seed ${seed} never ticked`).toBe('asked');
  return { ...done, session: s, snap, topology, tookMs: waited };
}

const node = (snap: SimSnapshot, id: string) => snap.nodes[id]!;
const busy = (t: Topology, snap: SimSnapshot, id: string) =>
  probeValue({ of: 'busy', node: id }, t, snap) ?? 0;

/** A design run from its opening for `ms`, returning the highest failing share and the snapshot. */
function settle(t: Topology, seed: number, ms: number) {
  const e = new Engine(t, seed);
  let worstFail = 0;
  let worstWait = 0;
  for (let at = 0; at < ms; at += 100) {
    runFor(e, 100);
    const s = e.snapshot();
    worstFail = Math.max(worstFail, s.system.errorRate);
    const w = probeValue({ of: 'waiting', node: 'line' }, t, s);
    if (w !== null) worstWait = Math.max(worstWait, w);
  }
  return { snap: e.snapshot(), worstFail, worstWait, engine: e };
}

describe('every step holds its lesson, at several seeds', () => {
  it('1: at 600 visitors a second the web server fills first, the database is part idle', () => {
    for (const seed of SEEDS) {
      const r = drive(0, seed);
      const v = findBottleneck(r.topology, r.snap);
      expect(v.kind).toBe('problem');
      expect(v.kind === 'problem' ? v.nodeId : '').toBe('web');
      expect(busy(r.topology, r.snap, 'web')).toBeGreaterThanOrEqual(0.9);
      expect(busy(r.topology, r.snap, 'db')).toBeLessThan(0.7);
      expect(r.snap.system.errorRate).toBeGreaterThan(0.3);
      expect(r.snap.system.goodputRps).toBeLessThan(600 * 0.7);
      expect(r.session.why).toMatch(/^The web server filled up first\./);
      if (seed === 1) console.log('[1 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('1 what-if: a bigger web server just moves the limit to the database', () => {
    for (const seed of SEEDS) {
      const r = drive(0, seed, { whatIf: true });
      expect(busy(r.topology, r.snap, 'db')).toBeGreaterThanOrEqual(0.9);
      expect(r.snap.system.errorRate).toBeGreaterThanOrEqual(0.2);
      if (seed === 1) console.log('[1 what-if seed 1]', r.session.said);
    }
  });

  it('2: three web servers keep up, and the database is the limit', () => {
    for (const seed of SEEDS) {
      const a = drive(0, seed);
      const r = drive(1, seed);
      expect(busy(r.topology, r.snap, 'db')).toBeGreaterThanOrEqual(0.9);
      // The web servers' own work is light; what fills their slots is waiting on the database.
      expect(node(r.snap, 'web').utilization).toBeLessThan(0.6);
      expect(node(r.snap, 'db').throughput).toBeGreaterThan(
        node(r.snap, 'db').arrivalRate * 0.9,
      );
      // The database sets the ceiling: more web servers do not raise it much.
      expect(r.snap.system.goodputRps / a.snap.system.goodputRps).toBeLessThan(3);
      expect(node(r.snap, 'db').arrivalRate).toBeGreaterThan(
        node(a.snap, 'db').arrivalRate * 1.5,
      );
      expect(r.snap.system.errorRate).toBeGreaterThanOrEqual(0.2);
      if (seed === 1) console.log('[2 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('3: the cache answers most reads and the database load falls a lot', () => {
    for (const seed of SEEDS) {
      const before = drive(1, seed);
      const r = drive(2, seed);
      const cache = node(r.snap, 'cache');
      expect(cache.hitRate).toBeGreaterThanOrEqual(0.7);
      expect(node(r.snap, 'db').arrivalRate).toBeLessThan(cache.arrivalRate * 0.4);
      expect(busy(r.topology, r.snap, 'db')).toBeLessThan(0.6);
      expect(busy(r.topology, r.snap, 'db')).toBeLessThan(
        busy(before.topology, before.snap, 'db'),
      );
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      if (seed === 1) console.log('[3 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('3 what-if: a restarted cache fails visits, comes back empty, and refills', () => {
    for (const seed of SEEDS) {
      const r = drive(2, seed, { whatIf: true });
      expect(r.session.peaks.failPeak).toBeGreaterThan(0.9);
      expect(node(r.snap, 'cache').cachedKeys ?? 0).toBeGreaterThanOrEqual(20);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      if (seed === 1) console.log('[3 what-if seed 1]', r.session.said);
    }
  });

  it('4: at the grown load the single database is the limit again', () => {
    for (const seed of SEEDS) {
      const t = designAt(Q, 3);
      const e = new Engine(t, seed);
      runFor(e, THINK_MS + 8000);
      const s = e.snapshot();
      expect(busy(t, s, 'db')).toBeGreaterThanOrEqual(0.9);
      const v = findBottleneck(t, s);
      expect(v.kind === 'problem' ? v.nodeId : '').toBe('db');
      expect(node(s, 'web').utilization).toBeLessThan(0.7);
      expect(s.system.errorRate).toBeGreaterThan(0.02);
    }
  });

  it('4: copies share the misses at the price of some stale reads', () => {
    for (const seed of SEEDS) {
      const r = drive(3, seed);
      const db = node(r.snap, 'db');
      expect(r.topology.nodes.find((n) => n.id === 'db')?.kind).toBe('replica');
      expect(busy(r.topology, r.snap, 'db')).toBeLessThan(0.6);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(db.staleReadRate).toBeGreaterThan(0.01);
      expect(db.staleReadRate).toBeLessThan(0.5);
      expect(r.session.why).toMatch(/^3 copies shared the \d/);
      if (seed === 1) console.log('[4 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('4: the stale reads show on the canvas as an old read on the database', () => {
    for (const seed of SEEDS) {
      const r = drive(3, seed);
      const e = new Engine(r.topology, seed);
      e.startOpLog();
      runFor(e, 9000);
      const found = oldReadsFound(e, e.snapshot().system.timeMs);
      expect(found?.count ?? 0).toBeGreaterThan(0);
      const marks = oldReadMarks(Q.steps[3]!, 'watch', found);
      expect(marks?.get('db')).toMatch(/^Old read: k\d+$/);
      // Not while the guess is still being made.
      expect(oldReadMarks(Q.steps[3]!, 'predict', found)).toBeUndefined();
      if (seed === 1) console.log('[4 marks seed 1]', found?.count, marks?.get('db'));
    }
  });

  it('4 what-if: more lag means more stale reads', () => {
    for (const seed of SEEDS) {
      const before = drive(3, seed);
      const r = drive(3, seed, { whatIf: true });
      expect(node(r.snap, 'db').staleReadRate).toBeGreaterThanOrEqual(0.4);
      expect(node(r.snap, 'db').staleReadRate).toBeGreaterThan(
        node(before.snap, 'db').staleReadRate,
      );
      expect(r.session.said).toMatch(/^With 2(\.0)?s of lag, \d/);
      if (seed === 1) console.log('[4 what-if seed 1]', r.session.said);
    }
  });

  it('5: without the queue most uploads fail in the burst; with it none do', () => {
    for (const seed of SEEDS) {
      const direct = settle(designAt(Q, 4), seed, 30_000);
      expect(direct.worstFail).toBeGreaterThan(0.5);
      const queued = drive(4, seed);
      expect(queued.session.peaks.failPeak).toBeLessThan(0.02);
      expect(queued.session.why).toMatch(/failed most uploads/);
      expect(queued.session.peaks.waitPeak).toBeGreaterThan(20);
      expect(queued.session.peaks.workerBusy).toBeGreaterThan(0.8);
      // The line drains by the time the step ticks.
      expect(
        probeValue({ of: 'waiting', node: 'line' }, queued.topology, queued.snap),
      ).toBeLessThan(1);
      if (seed === 1) {
        console.log('[5 seed 1]', queued.tookMs, 'ms', queued.session.why);
        console.log('  direct peak failing', direct.worstFail.toFixed(2));
      }
    }
  });

  it('5 what-if: with the workers stopped the line only grows, and visitors still get answers', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed, { whatIf: true });
      expect(r.session.peaks.waitPeak).toBeGreaterThanOrEqual(30);
      expect(r.session.peaks.failPeak).toBeLessThan(0.02);
      // The pause has just ended; the workers are still far below their 40 a second.
      expect(node(r.snap, 'workers').throughput).toBeLessThan(10);
      if (seed === 1) console.log('[5 what-if seed 1]', r.session.said);
    }
  });

  it('6: four shards take several times what one does', () => {
    for (const seed of SEEDS) {
      const one = settle(designAt(Q, 5), seed, 8000);
      const r = drive(5, seed);
      expect(one.snap.system.errorRate).toBeGreaterThan(0.4);
      expect(r.snap.system.errorRate).toBeLessThan(0.05);
      expect(r.snap.system.goodputRps / one.snap.system.goodputRps).toBeGreaterThan(
        2.5,
      );
      expect(node(r.snap, 'store').shardUtilization).toHaveLength(4);
      if (seed === 1) {
        console.log('[6 seed 1]', r.tookMs, 'ms', r.session.why);
        console.log(
          '  one shard goodput',
          one.snap.system.goodputRps.toFixed(0),
          'four',
          r.snap.system.goodputRps.toFixed(0),
        );
      }
    }
  });

  it('6 what-if: a hot key melts one shard, and more shards do not help', () => {
    for (const seed of SEEDS) {
      const r = drive(5, seed, { whatIf: true });
      const store = node(r.snap, 'store');
      expect(busy(r.topology, r.snap, 'store')).toBeGreaterThanOrEqual(0.9);
      expect(
        probeValue({ of: 'shardAverage', node: 'store' }, r.topology, r.snap),
      ).toBeLessThan(0.8);
      expect(r.snap.system.errorRate).toBeGreaterThanOrEqual(0.2);
      expect(store.shardUtilization).toHaveLength(4);
      // Eight shards with the same hot key: still failing.
      const more = applyChange(r.topology, {
        kind: 'config',
        node: 'store',
        patch: { shardCount: 8 },
      });
      const e = new Engine(more, seed);
      runFor(e, 10_000);
      expect(e.snapshot().system.errorRate).toBeGreaterThanOrEqual(0.1);
      const even = new Engine(
        applyChange(more, {
          kind: 'config',
          node: 'store',
          patch: { hotKeyFraction: 0 },
        }),
        seed,
      );
      runFor(even, 10_000);
      expect(even.snapshot().system.errorRate).toBeLessThan(0.02);
      if (seed === 1) console.log('[6 what-if seed 1]', r.session.said);
    }
  });

  it('7: the finished design settles with every path running', () => {
    for (const seed of SEEDS) {
      const r = drive(6, seed);
      expect(node(r.snap, 'cache').hitRate).toBeGreaterThanOrEqual(0.7);
      expect(busy(r.topology, r.snap, 'db')).toBeLessThan(0.6);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(r.session.why).toMatch(/^Final numbers: the cache answers \d/);
      if (seed === 1) console.log('[7 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });
});

describe('the copy', () => {
  const sentences = Q.steps.flatMap((s) => [
    s.banner,
    s.why,
    s.whatIf?.say ?? '',
    s.predict?.ask ?? '',
    ...(s.predict?.choices ?? []),
    s.act?.label ?? '',
    s.whatIf?.label ?? '',
    s.interviewers?.ask ?? '',
    s.interviewers?.hint ?? '',
    ...(s.wrapUp?.cannotShow.map((c) => c.say) ?? []),
    ...(s.wrapUp?.reading.map((r) => r.note) ?? []),
  ]);
  const intro = Q.intro
    ? [
        ...Q.intro.does,
        ...Q.intro.how.lines,
        ...Q.intro.quoted.map((q) => q.say),
        Q.intro.method,
        Q.intro.framing.say,
        Q.blurb,
        Q.name,
      ]
    : [];

  it('has no em dash', () => {
    for (const t of [...sentences, ...intro]) expect(t).not.toMatch(/—|–/);
  });

  it('writes no result number by hand into a why or a what-if', () => {
    for (const s of Q.steps) {
      const bare = (t: string) => t.replace(/\{\w+\}/g, '');
      expect(bare(s.why)).not.toMatch(/\d/);
      if (s.whatIf) expect(bare(s.whatIf.say)).not.toMatch(/\d/);
    }
  });

  it('puts digits only in the question screen, as labelled quotes with links', () => {
    expect(Q.intro).toBeDefined();
    for (const q of Q.intro!.quoted) {
      expect(q.by).toMatch(/ assumes$/);
      expect(q.ref.href).toMatch(/^https:\/\//);
    }
    for (const s of Q.steps) {
      expect(s.banner).not.toMatch(/\d/);
      expect(s.whatIf?.label ?? '').not.toMatch(/\d/);
    }
  });

  it('links only to https pages, with limits and three to five readings in the wrap-up', () => {
    const w = Q.steps[Q.steps.length - 1]!.wrapUp!;
    expect(w.cannotShow.length).toBeGreaterThanOrEqual(5);
    expect(w.reading.length).toBeGreaterThanOrEqual(3);
    expect(w.reading.length).toBeLessThanOrEqual(5);
    for (const h of [
      ...w.cannotShow.map((c) => c.ref.href),
      ...w.reading.map((r) => r.ref.href),
      Q.intro!.how.by.href,
      Q.intro!.framing.ref.href,
    ])
      expect(h).toMatch(/^https:\/\//);
  });

  it('gives every step but the wrap-up an interviewer line', () => {
    for (const s of Q.steps.slice(0, -1)) {
      expect(s.interviewers?.ask.length ?? 0).toBeGreaterThan(10);
      expect(s.interviewers?.hint.length ?? 0).toBeGreaterThan(10);
    }
  });

  it('only uses holes that have a fact', () => {
    for (const s of Q.steps) {
      for (const [tpl, facts] of [
        [s.why, s.facts],
        [s.whatIf?.say ?? '', s.whatIf?.facts ?? {}],
      ] as const) {
        for (const m of tpl.matchAll(/\{(\w+)\}/g)) expect(facts).toHaveProperty(m[1]!);
      }
    }
  });

  it('puts the right choice at a valid index in every step', () => {
    for (const s of Q.steps) {
      if (!s.predict) continue;
      expect(s.predict.choices.length).toBeGreaterThanOrEqual(2);
      expect(s.predict.choices.length).toBeLessThanOrEqual(3);
      expect(s.predict.answer).toBeLessThan(s.predict.choices.length);
    }
  });

  it('keeps every banner short', () => {
    for (const s of Q.steps) expect(s.banner.length).toBeLessThan(520);
  });
});
