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
import { VIDEO_STREAMING as Q } from './videoStreaming';

/* ------------------------------------------------------------------ *
 * The video streaming lesson, run on the real engine, one step at a time
 * the way a student would drive it. What is asserted is the claim each step
 * teaches, so an engine change that stops the lesson from happening fails
 * here before it reaches a student.
 * ------------------------------------------------------------------ */

const SEEDS = [1, 2, 3, 4, 5];
const THINK_MS = 6000;
const FRAME_MS = 16;
const STEP = {
  origin: 0,
  cdn: 1,
  tail: 2,
  encode: 3,
  burst: 4,
  done: 5,
} as const;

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

/** Average of a reading over `ms` of a run, sampled every 100 ms. */
function average(engine: Engine, ms: number, read: (s: SimSnapshot) => number): number {
  let sum = 0;
  let n = 0;
  for (let t = 0; t < ms; t += 100) {
    runFor(engine, 100);
    sum += read(engine.snapshot());
    n++;
  }
  return sum / n;
}

describe('every step holds its lesson, at several seeds', () => {
  it('1: the video servers fill first while object storage is far from full', () => {
    for (const seed of SEEDS) {
      const r = drive(STEP.origin, seed);
      const v = findBottleneck(r.topology, r.snap);
      expect(v.kind).toBe('problem');
      expect(v.kind === 'problem' ? v.nodeId : '').toBe('servers');
      expect(r.session.why).toMatch(/^The video servers filled up first\./);
      expect(r.snap.system.goodputRps).toBeLessThan(r.snap.system.offeredRps * 0.7);
      expect(r.snap.system.errorRate).toBeGreaterThan(0.3);
      expect(node(r.snap, 'blobs').utilization).toBeLessThan(0.6);
      if (seed === 1) console.log('[1 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('1 what-if: with storage down every play fails', () => {
    for (const seed of SEEDS) {
      const r = drive(STEP.origin, seed, { whatIf: true });
      expect(r.snap.system.errorRate).toBeGreaterThan(0.9);
      if (seed === 1) console.log('[1 what-if seed 1]', r.session.said);
    }
  });

  it('2: the CDN answers most views and the origin barely notices', () => {
    for (const seed of SEEDS) {
      const r = drive(STEP.cdn, seed);
      const cdn = node(r.snap, 'cdn');
      expect(cdn.hitRate).toBeGreaterThanOrEqual(0.6);
      expect(node(r.snap, 'servers').arrivalRate).toBeLessThan(cdn.arrivalRate * 0.4);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(r.session.why).toMatch(/^The CDN answered \d/);
      if (seed === 1) console.log('[2 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('2 what-if: a restarted CDN fails views, comes back empty and refills', () => {
    for (const seed of SEEDS) {
      const r = drive(STEP.cdn, seed, { whatIf: true });
      expect(r.session.peaks.failPeak).toBeGreaterThan(0.9);
      expect(node(r.snap, 'cdn').cachedKeys ?? 0).toBeGreaterThanOrEqual(12);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      if (seed === 1) console.log('[2 what-if seed 1]', r.session.said);
    }
  });

  it('3: spread evenly over all videos, the CDN hit rate falls and failures return', () => {
    for (const seed of SEEDS) {
      const before = drive(STEP.cdn, seed);
      const r = drive(STEP.tail, seed);
      const hit = node(r.snap, 'cdn').hitRate ?? 1;
      expect(hit).toBeLessThan(0.4);
      expect(hit).toBeLessThan((node(before.snap, 'cdn').hitRate ?? 0) * 0.6);
      expect(node(r.snap, 'servers').arrivalRate).toBeGreaterThan(
        node(before.snap, 'servers').arrivalRate * 1.8,
      );
      expect(r.snap.system.errorRate).toBeGreaterThan(0.15);
      if (seed === 1) console.log('[3 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('3 what-if: a bigger edge brings the hit rate back', () => {
    for (const seed of SEEDS) {
      const r = drive(STEP.tail, seed, { whatIf: true });
      expect(node(r.snap, 'cdn').hitRate ?? 0).toBeGreaterThanOrEqual(0.6);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      if (seed === 1) console.log('[3 what-if seed 1]', r.session.said);
    }
  });

  it('4: one upload becomes four stored files, and viewers are unaffected', () => {
    for (const seed of SEEDS) {
      const r = drive(STEP.encode, seed);
      const farm = node(r.snap, 'farm');
      const jobs = farm.throughput;
      expect(jobs).toBeGreaterThan(0);
      expect(Math.abs((farm.outputRate ?? 0) - jobs * 4)).toBeLessThan(jobs * 0.5);
      expect(r.session.why).toMatch(
        /^The farm finished \d.* One upload became 4 stored files\.$/,
      );
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      // Over a stretch, storage writes average about four per finished job.
      const out = average(r.engine, 60_000, (s) => node(s, 'farm').outputRate ?? 0);
      const done = average(r.engine, 60_000, (s) => node(s, 'farm').throughput);
      expect(done).toBeGreaterThan(0.6);
      expect(out / done).toBeGreaterThan(3);
      expect(out / done).toBeLessThan(5);
      if (seed === 1) console.log('[4 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('4 what-if: one version per upload cuts storage writes to the job rate', () => {
    for (const seed of SEEDS) {
      const r = drive(STEP.encode, seed, { whatIf: true });
      expect(node(r.snap, 'farm').outputRate ?? 0).toBeLessThan(3.5);
      const out = average(r.engine, 60_000, (s) => node(s, 'farm').outputRate ?? 0);
      const done = average(r.engine, 60_000, (s) => node(s, 'farm').throughput);
      expect(out / done).toBeGreaterThan(0.7);
      expect(out / done).toBeLessThan(1.4);
      if (seed === 1) console.log('[4 what-if seed 1]', r.session.said);
    }
  });

  it('5: at the burst rate one farm falls behind, and more encoders drain the line', () => {
    for (const seed of SEEDS) {
      // The problem on screen before the fix: the line only grows.
      const e = new Engine(designAt(Q, STEP.burst), seed);
      runFor(e, 4000);
      const early = node(e.snapshot(), 'encodeq').queued;
      runFor(e, 12_000);
      const late = node(e.snapshot(), 'encodeq').queued;
      expect(late).toBeGreaterThan(early + 15);

      const r = drive(STEP.burst, seed);
      const peak = r.session.peaks.queuePeak!;
      expect(peak).toBeGreaterThan(8);
      expect(node(r.snap, 'encodeq').queued).toBeLessThan(5);
      expect(node(r.snap, 'encodeq').queued).toBeLessThan(peak);
      // The farm really is bigger, and the viewers did not feel it.
      expect(node(r.snap, 'farm').instances ?? 0).toBe(16);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      if (seed === 1) console.log('[5 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('5 what-if: with the farm stalled the line grows, uploads are accepted, viewers are fine', () => {
    for (const seed of SEEDS) {
      const r = drive(STEP.burst, seed, { whatIf: true });
      expect(node(r.snap, 'encodeq').queued).toBeGreaterThanOrEqual(30);
      expect(node(r.snap, 'farm').throughput).toBe(0);
      expect(node(r.snap, 'encodeq').errorRate).toBeLessThan(0.05);
      expect(node(r.snap, 'cdn').errorRate).toBeLessThan(0.02);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      if (seed === 1) console.log('[5 what-if seed 1]', r.session.said);
    }
  });

  it('6: the finished design settles', () => {
    for (const seed of SEEDS) {
      const r = drive(STEP.done, seed);
      expect(node(r.snap, 'cdn').hitRate).toBeGreaterThanOrEqual(0.6);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(node(r.snap, 'encodeq').queued).toBeLessThan(5);
      expect(r.session.why).toMatch(/^Final numbers: the CDN answers \d/);
      if (seed === 1) console.log('[6 seed 1]', r.tookMs, 'ms', r.session.why);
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

  it('never calls a request a whole file', () => {
    for (const s of Q.steps) {
      for (const t of [s.banner, s.why, s.whatIf?.say ?? '', s.predict?.ask ?? '']) {
        expect(t).not.toMatch(/\b\d+\s?(GB|TB|MB)\b/);
      }
    }
  });

  it('writes no result number by hand into a why or a what-if', () => {
    for (const s of Q.steps) {
      const bare = (t: string) => t.replace(/\{\w+\}/g, '');
      expect(bare(s.why)).not.toMatch(/\d/);
      if (s.whatIf) expect(bare(s.whatIf.say)).not.toMatch(/\d/);
    }
  });

  it('puts digits only in the question screen as labelled quotes with links', () => {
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

  it('links only to https pages, with seven limits and three to five readings', () => {
    const w = Q.steps[Q.steps.length - 1]!.wrapUp!;
    expect(w.cannotShow).toHaveLength(7);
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

  it('puts the right choice at a valid index in every question', () => {
    for (const s of Q.steps) {
      if (!s.predict) continue;
      expect(s.predict.choices.length).toBeGreaterThanOrEqual(2);
      expect(s.predict.choices.length).toBeLessThanOrEqual(3);
      expect(s.predict.answer).toBeLessThan(s.predict.choices.length);
    }
  });
});
