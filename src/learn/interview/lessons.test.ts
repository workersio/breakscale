import { describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import type { SimSnapshot, Topology } from '../../sim/types';
import { findBottleneck } from '../bottleneck';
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
  runFor(engine, THINK_MS);
  let s = enter(Q, i);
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
  engine.recordFailure(w.node, w.fault, w.opts);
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
      // The engine does not stampede the database here, and the copy says so.
      expect(peaks.dbPeak).toBeLessThan(node(r.snap, 'cache').arrivalRate * 0.5);
      if (seed === 1) console.log('[c what-if seed 1]', r.tookMs, 'ms', r.session.said);
    }
  });

  it('d: a queue absorbs the burst and the database stays calm', () => {
    for (const seed of SEEDS) {
      const r = drive(3, seed);
      expect(node(r.snap, 'queue').queued).toBeGreaterThanOrEqual(100);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(node(r.snap, 'queue').shedRate).toBe(0);
      if (seed === 1) console.log('[d seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('d: without the queue the same burst knocks the database over', () => {
    for (const seed of SEEDS) {
      const t = designAt(Q, 3);
      const e = new Engine(t, seed);
      let worst = 0;
      for (let ms = 0; ms < 20_000; ms += 100) {
        runFor(e, 100);
        worst = Math.max(worst, e.snapshot().system.errorRate);
      }
      expect(worst).toBeGreaterThan(0.05);
    }
  });

  it('d what-if: a stopped worker leaves counts waiting, and none are dropped', () => {
    for (const seed of SEEDS) {
      const r = drive(3, seed, { whatIf: true });
      expect(node(r.snap, 'queue').queued).toBeGreaterThanOrEqual(450);
      expect(node(r.snap, 'queue').shedRate).toBe(0);
      expect(r.snap.system.errorRate).toBeLessThan(0.05);
      if (seed === 1) console.log('[d what-if seed 1]', r.tookMs, 'ms', r.session.said);
    }
  });

  it('e: the finished design runs clean', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(r.snap.system.goodputRps).toBeGreaterThan(800);
      if (seed === 1) console.log('[e seed 1]', r.tookMs, 'ms', r.session.why);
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
  ]);

  it('has no em dash', () => {
    for (const t of sentences) expect(t).not.toMatch(/—|–/);
  });

  it('writes no result number by hand into a why or a what-if', () => {
    for (const s of Q.steps) {
      const bare = (t: string) => t.replace(/\{\w+\}/g, '');
      expect(bare(s.why)).not.toMatch(/\d/);
      if (s.whatIf) expect(bare(s.whatIf.say)).not.toMatch(/\d/);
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
