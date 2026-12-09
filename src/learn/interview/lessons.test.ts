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
import { URL_SHORTENER as Q } from './urlShortener';

/* ------------------------------------------------------------------ *
 * The lessons, run on the real engine.
 *
 * Each step is driven the way a student would: the design opens, the run
 * goes on while they think, the button is pressed, and the session is fed
 * a snapshot ten times a second until it ticks. What is asserted is the
 * claim the step teaches, so a change to the engine that stops the lesson
 * from happening fails here, before it reaches a student.
 * ------------------------------------------------------------------ */

const SEEDS = [1, 2, 3, 4, 5];
/** What a student spends reading before pressing the button. */
const THINK_MS = 4000;
const FRAME_MS = 16;

interface Run {
  readonly session: Session;
  readonly snap: SimSnapshot;
  readonly topology: Topology;
  readonly engine: Engine;
  /** Simulated ms from the button to the tick. */
  readonly tookMs: number;
}

function runFor(engine: Engine, ms: number): void {
  for (let t = 0; t < ms; t += FRAME_MS) engine.advance(FRAME_MS);
}

/** Drive step `i` to its sentence, then optionally its what-if. */
function drive(
  i: number,
  seed: number,
  opts: { whatIf?: boolean; from?: Run } = {},
): Run {
  const step = Q.steps[i]!;
  let topology = opts.from?.topology ?? designAt(Q, i);
  let engine = new Engine(topology, seed);
  let s = enter(Q, i);
  for (let at = 0; at < THINK_MS; at += 100) {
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
  while (s.phase === 'watch' && waited < 60_000) {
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
  while (s.phase === 'ask' && waited < 60_000) {
    runFor(engine, 100);
    waited += 100;
    snap = engine.snapshot();
    s = advanceSession(s, step, topology, snap);
  }
  expect(s.phase, `what-if ${i} seed ${seed} never ticked`).toBe('asked');
  return { ...done, session: s, snap, tookMs: waited };
}

const node = (snap: SimSnapshot, id: string) => snap.nodes[id]!;

describe('every step holds its lesson, at several seeds', () => {
  it('a: at 1,000 clicks a second the database fills first', () => {
    for (const seed of SEEDS) {
      const r = drive(0, seed);
      const v = findBottleneck(r.topology, r.snap);
      expect(v.kind).toBe('problem');
      expect(v.kind === 'problem' ? v.nodeId : '').toBe('db');
      expect(r.session.why).toMatch(/^The database fills up first\./);
      expect(r.snap.system.errorRate).toBeGreaterThan(0.2);
      if (seed === 1) console.log('[a seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('b: more servers leave the database as the limit', () => {
    for (const seed of SEEDS) {
      const a = drive(0, seed);
      const b = drive(1, seed);
      // The same few hundred a second get through: the database sets it.
      const before = a.snap.system.goodputRps;
      const after = b.snap.system.goodputRps;
      expect(after / before).toBeGreaterThan(0.6);
      expect(after / before).toBeLessThan(1.5);
      expect(node(b.snap, 'db').utilization).toBeGreaterThan(0.9);
      expect(node(b.snap, 'api').utilization).toBeLessThan(0.5);
      expect(node(b.snap, 'db').arrivalRate).toBeGreaterThan(
        node(a.snap, 'db').arrivalRate * 0.9,
      );
      if (seed === 1) {
        console.log('[b seed 1]', b.tookMs, 'ms', b.session.why);
        console.log('  goodput before', before.toFixed(0), 'after', after.toFixed(0));
      }
    }
  });

  it('c: the cache keeps most reads from the database', () => {
    for (const seed of SEEDS) {
      const r = drive(2, seed);
      const cache = node(r.snap, 'cache');
      expect(cache.hitRate).toBeGreaterThanOrEqual(0.7);
      expect(node(r.snap, 'db').arrivalRate).toBeLessThan(cache.arrivalRate * 0.5);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      if (seed === 1) console.log('[c seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('c what-if: a restarted cache fails clicks, comes back empty, and refills', () => {
    for (const seed of SEEDS) {
      const r = drive(2, seed, { whatIf: true });
      const peaks = r.session.peaks;
      expect(peaks.failPeak).toBeGreaterThan(0.9);
      expect(node(r.snap, 'cache').cachedKeys ?? 0).toBeGreaterThanOrEqual(20);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      if (seed === 1) console.log('[c what-if seed 1]', r.tookMs, 'ms', r.session.said);
    }
  });

  it('d: at the grown load the single database is stuck again, before the copies', () => {
    for (const seed of SEEDS) {
      const t = designAt(Q, 3);
      const e = new Engine(t, seed);
      runFor(e, THINK_MS + 8000);
      const s = e.snapshot();
      expect(node(s, 'db').utilization).toBeGreaterThan(0.9);
      expect(s.system.errorRate).toBeGreaterThan(0.02);
    }
  });

  it('d: copies share the misses, at the price of some stale reads', () => {
    for (const seed of SEEDS) {
      const r = drive(3, seed);
      const db = node(r.snap, 'db');
      expect(r.topology.nodes.find((n) => n.id === 'db')?.kind).toBe('replica');
      expect(db.utilization).toBeLessThan(0.6);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(db.staleReadRate).toBeGreaterThan(0.01);
      expect(db.staleReadRate).toBeLessThan(0.5);
      expect(r.session.why).toMatch(/^The 3 copies shared the \d/);
      expect(r.session.why).toMatch(/of reads came from a copy that was behind\./);
      if (seed === 1) console.log('[d seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('d: the stale reads show on the canvas as an old read on the database', () => {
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
      if (seed === 1) console.log('[d marks seed 1]', found?.count, marks?.get('db'));
    }
  });

  it('d what-if: more lag means more stale reads', () => {
    for (const seed of SEEDS) {
      const before = drive(3, seed);
      const r = drive(3, seed, { whatIf: true });
      expect(node(r.snap, 'db').staleReadRate).toBeGreaterThanOrEqual(0.4);
      expect(node(r.snap, 'db').staleReadRate).toBeGreaterThan(
        node(before.snap, 'db').staleReadRate,
      );
      expect(r.session.said).toMatch(/^With 2(\.0)?s of lag, \d/);
      if (seed === 1) console.log('[d what-if seed 1]', r.tookMs, 'ms', r.session.said);
    }
  });

  /** The highest busy reading of a part over a stretch of a run. */
  function peakBusy(t: Topology, seed: number, id: string, ms: number): number {
    const e = new Engine(t, seed);
    runFor(e, THINK_MS);
    let worst = 0;
    for (let at = 0; at < ms; at += 100) {
      runFor(e, 100);
      worst = Math.max(
        worst,
        probeValue({ of: 'busy', node: id }, t, e.snapshot()) ?? 0,
      );
    }
    return worst;
  }

  it('e: the API servers are the part that gives out first, and the guess says so', () => {
    const viral = Q.steps[4]!;
    expect(viral.predict!.choices).toEqual([
      'The cache',
      'The database',
      'The API servers',
    ]);
    expect(viral.predict!.answer).toBe(2);
    for (const seed of SEEDS) {
      const p = drive(4, seed).session.peaks;
      expect(p.apiPeak).toBeGreaterThan(p.dbPeak!);
      expect(p.apiPeak).toBeGreaterThan(p.cachePeak!);
    }
  });

  it('e: a viral link spike is soaked up by the cache, so the database stays calm', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed);
      const p = r.session.peaks;
      expect(p.peakLoad).toBeGreaterThan(5000);
      expect(node(r.snap, 'cache').hitRate).toBeGreaterThan(0.9);
      expect(p.dbPeak).toBeLessThan(0.4);
      // The load landed on the API servers, which is where clicks failed.
      expect(p.apiPeak).toBeGreaterThan(p.dbPeak!);
      expect(p.failPeak).toBeGreaterThan(0.05);
      if (seed === 1) console.log('[e seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('e: it depends on the hit rate: the same spike with an even spread hits the database', () => {
    for (const seed of SEEDS) {
      const viral = drive(4, seed);
      const spread = applyChange(viral.topology, {
        kind: 'config',
        node: 'client',
        patch: { keySkew: 1.3 },
      });
      const spreadPeak = peakBusy(spread, seed, 'db', 14_000);
      expect(spreadPeak).toBeGreaterThan(viral.session.peaks.dbPeak! * 1.3);
    }
  });

  it('f: the limiter lets a steady few through and turns the rest away at once', () => {
    for (const seed of SEEDS) {
      const r = drive(5, seed);
      const lim = node(r.snap, 'limiter');
      expect(lim.admittedRate ?? 0).toBeLessThan(45);
      expect(lim.admittedRate ?? 0).toBeGreaterThan(15);
      expect(lim.throttledRate ?? 0).toBeGreaterThan(400);
      expect(node(r.snap, 'links').utilization).toBeLessThan(0.5);
      expect(r.session.why).toMatch(
        /^Creators asked for \d+ new links a second\. The limiter let/,
      );
      if (seed === 1) console.log('[f seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('f what-if: with no limit the write path is stuck and finishes few of them', () => {
    for (const seed of SEEDS) {
      const r = drive(5, seed, { whatIf: true });
      expect(node(r.snap, 'limiter').throttledRate ?? 0).toBe(0);
      expect(node(r.snap, 'limiter').admittedRate ?? 0).toBeGreaterThan(300);
      expect(node(r.snap, 'links').utilization).toBeGreaterThanOrEqual(0.9);
      expect(node(r.snap, 'links').throughput).toBeLessThan(150);
      if (seed === 1) console.log('[f what-if seed 1]', r.tookMs, 'ms', r.session.said);
    }
  });

  it('f: the viral burst is over before the creates step, and clicks are not harmed', () => {
    for (const seed of SEEDS) {
      const t = designAt(Q, 5);
      const c = t.nodes.find((n) => n.id === 'client')!.config;
      expect(c.traffic).toBe('steady');
      const r = drive(5, seed);
      // The visitors' own path: the first API server is the one clicks reach.
      const api = node(r.snap, 'api');
      if (seed === 1) console.log('[f clicks]', api.errorRate, api.utilization);
      expect(api.errorRate).toBeLessThan(0.02);
      expect(api.utilization).toBeLessThan(0.45);
    }
  });

  it('g: the finished design settles', () => {
    for (const seed of SEEDS) {
      const r = drive(6, seed);
      expect(node(r.snap, 'cache').hitRate).toBeGreaterThanOrEqual(0.7);
      expect(node(r.snap, 'db').utilization).toBeLessThan(0.6);
      expect(node(r.snap, 'links').utilization).toBeLessThan(0.5);
      expect(r.session.why).toMatch(/^Final numbers: the cache answers \d/);
      if (seed === 1) console.log('[g seed 1]', r.tookMs, 'ms', r.session.why);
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
    ...(Q.intro
      ? [
          ...Q.intro.does,
          ...Q.intro.how.lines,
          ...Q.intro.quoted.map((q) => q.say),
          Q.intro.method,
          Q.intro.framing.say,
        ]
      : []),
  ]);

  it('has no em dash', () => {
    for (const t of sentences) expect(t).not.toMatch(/—|–/);
  });

  it('writes no result number by hand into a why or a what-if', () => {
    for (const s of Q.steps) {
      // "99 in 100" names the percentile; it is a label, not a result.
      const bare = (t: string) => t.replace(/\{\w+\}/g, '').replace('99 in 100', '');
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
    // Nowhere else is a result number written by hand: banners, guesses and
    // labels name no measured figure.
    for (const s of Q.steps) {
      expect(s.banner).not.toMatch(/\d/);
      expect(s.whatIf?.label ?? '').not.toMatch(/\d/);
    }
  });

  it('links only to https pages, six limits and five readings in the wrap-up', () => {
    const w = Q.steps[Q.steps.length - 1]!.wrapUp!;
    expect(w.cannotShow).toHaveLength(6);
    expect(w.reading).toHaveLength(5);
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

  it('puts the right choice at a valid index in every question', () => {
    for (const s of Q.steps) {
      if (!s.predict) continue;
      expect(s.predict.choices.length).toBeGreaterThanOrEqual(2);
      expect(s.predict.choices.length).toBeLessThanOrEqual(3);
      expect(s.predict.answer).toBeLessThan(s.predict.choices.length);
    }
  });
});
