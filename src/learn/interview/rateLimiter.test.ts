import { describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import type { SimSnapshot, Topology } from '../../sim/types';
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
import { probeValue } from '../exampleTask';
import { RATE_LIMITER as Q } from './rateLimiter';

/* ------------------------------------------------------------------ *
 * The rate limiter lessons, run on the real engine.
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

/**
 * The mean of a reading over the next `ms` of a run. A limiter's rates are
 * read over a short window, and a clumpy client's swing a lot inside it, so
 * a claim about a rate is checked on a stretch, not on one snapshot.
 */
function mean(
  engine: Engine,
  _topology: Topology,
  ms: number,
  read: (snap: SimSnapshot) => number,
): number {
  let sum = 0;
  let n = 0;
  for (let at = 0; at < ms; at += 100) {
    runFor(engine, 100);
    sum += read(engine.snapshot());
    n++;
  }
  return sum / n;
}

/** A design opened at step `i`, left to run for what a student spends reading. */
function opened(i: number, seed: number): { engine: Engine; topology: Topology } {
  const topology = designAt(Q, i);
  const engine = new Engine(topology, seed);
  runFor(engine, THINK_MS);
  return { engine, topology };
}

/** One reading of a probe, zero when the part does not report it. */
function read(
  topology: Topology,
  snap: SimSnapshot,
  probe: Parameters<typeof probeValue>[0],
): number {
  return probeValue(probe, topology, snap) ?? 0;
}

const LIMIT = 150;

describe('every step holds its lesson, at several seeds', () => {
  it('a: a noisy client leaves the well-behaved one nearly unanswered', () => {
    for (const seed of SEEDS) {
      // Before the flood, the well-behaved client is answered in full.
      const calm = opened(0, seed);
      const calmServed = mean(calm.engine, calm.topology, 4000, (s) =>
        read(calm.topology, s, { of: 'served', node: 'good' }),
      );
      expect(calmServed).toBeGreaterThan(85);
      const r = drive(0, seed);
      expect(node(r.snap, 'noisy').arrivalRate).toBeGreaterThan(1500);
      expect(
        read(r.topology, r.snap, { of: 'busy', node: 'api' }),
      ).toBeGreaterThanOrEqual(0.9);
      expect(node(r.snap, 'good').throughput).toBeLessThan(calmServed * 0.5);
      expect(node(r.snap, 'good').errorRate).toBeGreaterThan(0.5);
      expect(r.session.why).toMatch(/^The noisy client sent [\d,]+ requests a second/);
      if (seed === 1) console.log('[a seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('b: a limiter on the noisy path admits its rate, turns the rest away, and the good client recovers', () => {
    for (const seed of SEEDS) {
      const flood = drive(0, seed);
      const r = drive(1, seed);
      const lim = (s: SimSnapshot) => node(s, 'limiter');
      const admitted = mean(
        r.engine,
        r.topology,
        5000,
        (s) => lim(s).admittedRate ?? 0,
      );
      expect(admitted).toBeGreaterThan(LIMIT * 0.9);
      expect(admitted).toBeLessThan(LIMIT * 1.1);
      expect(lim(r.snap).throttledRate ?? 0).toBeGreaterThan(1000);
      const good = mean(r.engine, r.topology, 5000, (s) => node(s, 'good').throughput);
      expect(good).toBeGreaterThan(85);
      expect(good).toBeGreaterThan(node(flood.snap, 'good').throughput * 2.5);
      expect(node(r.snap, 'api').utilization).toBeLessThan(0.6);
      expect(r.snap.system.p99).toBeLessThan(flood.snap.system.p99 * 0.7);
      expect(r.session.why).toMatch(/^The limiter's rate is 150 a second\./);
      if (seed === 1) console.log('[b seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('b what-if: with the limit lifted the good client suffers again', () => {
    for (const seed of SEEDS) {
      const r = drive(1, seed, { whatIf: true });
      expect(node(r.snap, 'good').throughput).toBeLessThan(60);
      expect(node(r.snap, 'limiter').throttledRate ?? 0).toBe(0);
      expect(
        read(r.topology, r.snap, { of: 'busy', node: 'api' }),
      ).toBeGreaterThanOrEqual(0.6);
      if (seed === 1) console.log('[b what-if seed 1]', r.tookMs, 'ms', r.session.said);
    }
  });

  it('c: a clumpy client under the limit is cut off by a small bucket, not by a big one', () => {
    for (const seed of SEEDS) {
      const small = opened(2, seed);
      const smallRefused = mean(small.engine, small.topology, 8000, (s) =>
        read(small.topology, s, { of: 'refused', node: 'limiter' }),
      );
      const smallP99 = mean(small.engine, small.topology, 8000, (s) => s.system.p99);
      const smallAsked = mean(small.engine, small.topology, 8000, (s) =>
        read(small.topology, s, { of: 'arriving', node: 'limiter' }),
      );
      // The average is under the limit, so the cuts are the bucket's doing.
      expect(smallAsked).toBeLessThan(LIMIT);
      expect(smallRefused).toBeGreaterThan(smallAsked * 0.3);

      const r = drive(2, seed);
      const refused = mean(r.engine, r.topology, 8000, (s) =>
        read(r.topology, s, { of: 'refused', node: 'limiter' }),
      );
      const asked = mean(r.engine, r.topology, 8000, (s) =>
        read(r.topology, s, { of: 'arriving', node: 'limiter' }),
      );
      const p99 = mean(r.engine, r.topology, 8000, (s) => s.system.p99);
      expect(asked).toBeLessThan(LIMIT);
      expect(refused).toBeLessThan(asked * 0.05);
      expect(refused).toBeLessThan(smallRefused * 0.1);
      // The cost named in the copy: let through whole, clumps hit the server at once.
      expect(p99).toBeGreaterThan(smallP99);
      expect(r.session.why).toMatch(/^With room for 80 tokens, the limiter let/);
      if (seed === 1) {
        console.log('[c seed 1]', r.tookMs, 'ms', r.session.why);
        console.log(
          '  small: refused',
          smallRefused.toFixed(0),
          'of',
          smallAsked.toFixed(0),
          'p99',
          smallP99.toFixed(0),
          '| big: refused',
          refused.toFixed(1),
          'p99',
          p99.toFixed(0),
        );
      }
    }
  });

  it('c what-if: shrinking the bucket again turns away most of the clumps', () => {
    for (const seed of SEEDS) {
      const r = drive(2, seed, { whatIf: true });
      const refused = mean(r.engine, r.topology, 6000, (s) =>
        read(r.topology, s, { of: 'refused', node: 'limiter' }),
      );
      const asked = mean(r.engine, r.topology, 6000, (s) =>
        read(r.topology, s, { of: 'arriving', node: 'limiter' }),
      );
      expect(asked).toBeLessThan(LIMIT);
      expect(refused).toBeGreaterThan(asked * 0.3);
      expect(r.session.said).toMatch(/^With room for only 3 tokens,/);
      if (seed === 1) console.log('[c what-if seed 1]', r.tookMs, 'ms', r.session.said);
    }
  });

  it('d: a counter on each server lets through about double what one in front does', () => {
    for (const seed of SEEDS) {
      const local = opened(3, seed);
      const total = mean(local.engine, local.topology, 6000, (s) => {
        return (
          (node(s, 'limiter-a').admittedRate ?? 0) +
          (node(s, 'limiter-b').admittedRate ?? 0)
        );
      });
      const eachA = mean(
        local.engine,
        local.topology,
        4000,
        (s) => node(s, 'limiter-a').admittedRate ?? 0,
      );
      const eachB = mean(
        local.engine,
        local.topology,
        4000,
        (s) => node(s, 'limiter-b').admittedRate ?? 0,
      );
      // Each counter sees only its share, and the client sends far more than
      // its share of the limit, so each lets through its own full limit.
      expect(eachA).toBeGreaterThan(90);
      expect(eachB).toBeGreaterThan(90);

      const r = drive(3, seed);
      const one = mean(
        r.engine,
        r.topology,
        6000,
        (s) => node(s, 'limiter').admittedRate ?? 0,
      );
      expect(one).toBeGreaterThan(90);
      expect(one).toBeLessThan(110);
      expect(total).toBeGreaterThan(one * 1.8);
      expect(node(r.snap, 'limiter').arrivalRate).toBeGreaterThan(400);
      expect(r.session.why).toMatch(
        /^One limiter in front saw all [\d,]+ requests a second/,
      );
      if (seed === 1) {
        console.log('[d seed 1]', r.tookMs, 'ms', r.session.why);
        console.log('  local total', total.toFixed(0), 'one', one.toFixed(0));
      }
    }
  });

  it('d what-if: the one count does not change when a server crashes', () => {
    for (const seed of SEEDS) {
      const r = drive(3, seed, { whatIf: true });
      const one = mean(
        r.engine,
        r.topology,
        4000,
        (s) => node(s, 'limiter').admittedRate ?? 0,
      );
      expect(one).toBeGreaterThan(90);
      expect(one).toBeLessThan(110);
      expect(node(r.snap, 'api').utilization).toBeLessThan(0.6);
      expect(r.session.said).toMatch(
        /^With the second server down, the single limiter still let through/,
      );
      if (seed === 1) console.log('[d what-if seed 1]', r.tookMs, 'ms', r.session.said);
    }
  });

  it('e: a plain limiter refuses important and unimportant alike, a shedder keeps the important', () => {
    for (const seed of SEEDS) {
      // The plain gate, as the step opens: it admits its rate out of a bigger offer.
      const plain = opened(4, seed);
      const plainAdmitted = mean(
        plain.engine,
        plain.topology,
        6000,
        (s) => node(s, 'limiter').admittedRate ?? 0,
      );
      const offered = mean(
        plain.engine,
        plain.topology,
        6000,
        (s) => node(s, 'limiter').arrivalRate,
      );
      // It keeps a fixed share of everything: well under half of the important ones too.
      expect(plainAdmitted / offered).toBeLessThan(0.5);

      const r = drive(4, seed);
      const kept = mean(
        r.engine,
        r.topology,
        6000,
        (s) => node(s, 'limiter').highAdmittedRate ?? 0,
      );
      const lost = mean(
        r.engine,
        r.topology,
        6000,
        (s) => node(s, 'limiter').highSheddedRate ?? 0,
      );
      const lowLost = mean(
        r.engine,
        r.topology,
        6000,
        (s) => node(s, 'limiter').lowSheddedRate ?? 0,
      );
      const admitted = mean(
        r.engine,
        r.topology,
        6000,
        (s) => node(s, 'limiter').admittedRate ?? 0,
      );
      expect(kept / (kept + lost)).toBeGreaterThan(0.93);
      expect(lowLost).toBeGreaterThan(300);
      // The same rate overall as the plain gate: only who is turned away differs.
      expect(admitted / plainAdmitted).toBeGreaterThan(0.85);
      expect(admitted / plainAdmitted).toBeLessThan(1.15);
      // And the shedder keeps far more of the important than the plain gate's share.
      expect(kept / (kept + lost)).toBeGreaterThan(plainAdmitted / offered + 0.4);
      expect(r.session.why).toMatch(
        /^The shedder let [\d,]+ important requests a second through/,
      );
      if (seed === 1) {
        console.log('[e seed 1]', r.tookMs, 'ms', r.session.why);
        console.log(
          '  plain admitted',
          plainAdmitted.toFixed(0),
          'of',
          offered.toFixed(0),
          '| shedder kept share',
          (kept / (kept + lost)).toFixed(2),
        );
      }
    }
  });

  it('e what-if: a crashed gate fails closed', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed, { whatIf: true });
      expect(r.snap.system.errorRate).toBeGreaterThan(0.6);
      expect(r.session.said).toMatch(
        /^With the shedder down, \d+% of all requests failed\./,
      );
      if (seed === 1) console.log('[e what-if seed 1]', r.tookMs, 'ms', r.session.said);
    }
  });

  it('f: the finished design settles', () => {
    for (const seed of SEEDS) {
      const r = drive(5, seed);
      const good = mean(r.engine, r.topology, 5000, (s) => node(s, 'good').throughput);
      expect(good).toBeGreaterThan(85);
      expect(node(r.snap, 'limiter').highAdmittedRate ?? 0).toBeGreaterThan(150);
      expect(node(r.snap, 'api').utilization).toBeLessThan(0.8);
      expect(r.session.why).toMatch(/^Final numbers: the shedder lets/);
      if (seed === 1) console.log('[f seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('the guesses are the ones the engine bears out', () => {
    expect(Q.steps.map((s) => s.predict?.answer)).toEqual([1, 0, 1, 1, 1, undefined]);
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
    expect(Q.name + Q.blurb).not.toMatch(/—|–/);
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
      expect(q.by).toMatch(/ (assumes|shows)$/);
      expect(q.ref.href).toMatch(/^https:\/\//);
    }
    // Nowhere else is a result number written by hand: banners, guesses and
    // labels name no measured figure.
    for (const s of Q.steps) {
      expect(s.banner).not.toMatch(/\d/);
      expect(s.predict?.ask ?? '').not.toMatch(/\d/);
      for (const c of s.predict?.choices ?? []) expect(c).not.toMatch(/\d/);
      expect(s.whatIf?.label ?? '').not.toMatch(/\d/);
      expect(s.act?.label ?? '').not.toMatch(/\d/);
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

  it('is course question three, with an id that matches the upcoming list', () => {
    expect(Q.id).toBe('rate-limiter');
    expect(Q.steps.at(-1)?.wrapUp).toBeDefined();
  });
});
