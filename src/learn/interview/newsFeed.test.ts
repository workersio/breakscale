import { describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import type { SimSnapshot, Topology } from '../../sim/types';
import { findBottleneck } from '../bottleneck';
import { probeValue } from '../exampleTask';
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
import { NEWS_FEED as Q } from './newsFeed';

/* ------------------------------------------------------------------ *
 * The news feed lessons, run on the real engine.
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
const logAt1 = (seed: number, tag: string, text: string | null) => {
  if (seed === 1) console.log(`[${tag} seed 1]`, text);
};

describe('every step holds its lesson, at several seeds', () => {
  it('1: read time, the posts database fills first and the guess says so', () => {
    const p = Q.steps[0]!.predict!;
    expect(p.choices[p.answer]).toBe('The posts database');
    for (const seed of SEEDS) {
      const r = drive(0, seed);
      const v = findBottleneck(r.topology, r.snap);
      expect(v.kind).toBe('problem');
      expect(v.kind === 'problem' ? v.nodeId : '').toBe('posts');
      expect(node(r.snap, 'posts').utilization).toBeGreaterThan(0.9);
      expect(node(r.snap, 'follows').utilization).toBeLessThan(0.7);
      expect(node(r.snap, 'feed').utilization).toBeLessThan(0.7);
      expect(r.snap.system.errorRate).toBeGreaterThan(0.2);
      expect(r.session.why).toMatch(/^The posts database was \d/);
      logAt1(seed, '1', r.session.why);
    }
  });

  it('1 what-if: with the follows lookup down no feed can be built', () => {
    for (const seed of SEEDS) {
      const r = drive(0, seed, { whatIf: true });
      expect(r.snap.system.errorRate).toBeGreaterThanOrEqual(0.9);
      logAt1(seed, '1 what-if', r.session.said);
    }
  });

  it('2: write time, a post becomes one write per follower and reads go calm', () => {
    for (const seed of SEEDS) {
      const before = drive(0, seed);
      const r = drive(1, seed);
      const topic = node(r.snap, 'topic');
      const ratio = (topic.publishAmplification ?? 0) / topic.arrivalRate;
      expect(topic.fanout).toBe(4);
      expect(ratio).toBeGreaterThan(3.3);
      expect(ratio).toBeLessThan(4.7);
      expect(node(r.snap, 'feed-cache').hitRate).toBeGreaterThan(0.9);
      expect(node(r.snap, 'posts').utilization).toBeLessThan(0.6);
      expect(node(r.snap, 'posts').utilization).toBeLessThan(
        node(before.snap, 'posts').utilization * 0.5,
      );
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(r.session.why).toMatch(/^Each second \d/);
      logAt1(seed, '2', r.session.why);
    }
  });

  it('2 what-if: more posts mean many times more feed writes', () => {
    for (const seed of SEEDS) {
      const r = drive(1, seed, { whatIf: true });
      const topic = node(r.snap, 'topic');
      expect(topic.publishAmplification ?? 0).toBeGreaterThan(300);
      expect((topic.publishAmplification ?? 0) / topic.arrivalRate).toBeGreaterThan(
        3.3,
      );
      expect(node(r.snap, 'feed-a').utilization).toBeLessThan(0.9);
      expect(r.session.said).toMatch(/^At \d/);
      logAt1(seed, '2 what-if', r.session.said);
    }
  });

  it('3: a burst of posts fills the line, which then drains, while reads stay up', () => {
    for (const seed of SEEDS) {
      const r = drive(2, seed);
      const p = r.session.peaks;
      expect(p.queueDepth).toBeGreaterThanOrEqual(30);
      expect(p.queueDepth).toBeLessThan(600);
      expect(
        probeValue({ of: 'waiting', node: 'fan-q' }, r.topology, r.snap),
      ).toBeLessThan(3);
      expect(node(r.snap, 'fan-q').shedRate).toBe(0);
      expect(p.p99).toBeLessThan(1000);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(r.session.why).toMatch(/^The line peaked at \d/);
      logAt1(seed, '3', r.session.why);
    }
  });

  it('3 what-if: with the workers stalled posts wait, and readers still read', () => {
    for (const seed of SEEDS) {
      const r = drive(2, seed, { whatIf: true });
      expect(
        probeValue({ of: 'waiting', node: 'fan-q' }, r.topology, r.snap),
      ).toBeGreaterThanOrEqual(100);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(node(r.snap, 'feed-cache').hitRate).toBeGreaterThan(0.9);
      logAt1(seed, '3 what-if', r.session.said);
    }
  });

  it('4: a huge account swamps its workers, and the normal ones are untouched', () => {
    for (const seed of SEEDS) {
      const r = drive(3, seed);
      expect(node(r.snap, 'big-workers').utilization).toBeGreaterThanOrEqual(0.9);
      expect(
        probeValue({ of: 'waiting', node: 'big-q' }, r.topology, r.snap),
      ).toBeGreaterThanOrEqual(60);
      expect(node(r.snap, 'fan-workers').utilization).toBeLessThan(0.5);
      const v = findBottleneck(r.topology, r.snap);
      expect(v.kind === 'problem' ? v.nodeId : '').toBe('big-workers');
      expect(r.session.why).toMatch(/^The huge account's workers were \d/);
      logAt1(seed, '4', r.session.why);
    }
  });

  it('5: merging on read leaves the workers calm and a hot cache answers', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed);
      expect(r.topology.nodes.some((n) => n.id === 'big-workers')).toBe(false);
      expect(node(r.snap, 'big-recent').hitRate).toBeGreaterThanOrEqual(0.9);
      expect(node(r.snap, 'fan-workers').utilization).toBeLessThan(0.5);
      expect(node(r.snap, 'posts').utilization).toBeLessThan(0.6);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(r.session.why).toMatch(/^With the merge on read/);
      logAt1(seed, '5', r.session.why);
    }
  });

  it('5 what-if: an empty hot cache sends the posts database a rush', () => {
    for (const seed of SEEDS) {
      const calm = drive(4, seed);
      const r = drive(4, seed, { whatIf: true });
      const p = r.session.peaks;
      expect(p.dbPeak).toBeGreaterThan(calm.snap.nodes.posts!.utilization * 2);
      expect(p.dbPeak).toBeGreaterThan(0.4);
      expect(p.failPeak).toBeGreaterThan(0.5);
      logAt1(seed, '5 what-if', r.session.said);
    }
  });

  it('6: a restarted feed cache hands its work to the posts database, and the step runs the restart', () => {
    for (const seed of SEEDS) {
      const r = drive(5, seed);
      const p = r.session.peaks;
      const c = node(r.snap, 'feed-cache');
      expect(c.hitRate).toBeGreaterThanOrEqual(0.85);
      expect(c.cachedKeys ?? 0).toBeGreaterThan(10);
      // Settled again: the database is back below where the restart pushed it.
      expect(node(r.snap, 'posts').utilization).toBeLessThan(0.6);
      expect(p.dbPeak).toBeGreaterThan(node(r.snap, 'posts').utilization * 2);
      expect(p.dbPeak).toBeGreaterThan(0.4);
      // Nothing else suffers first: the fan-out workers stay well under the database.
      expect(node(r.snap, 'fan-workers').utilization).toBeLessThan(p.dbPeak);
      expect(r.session.why).toMatch(/^The feed cache held up to \d+ remembered feeds/);
      logAt1(seed, '6', r.session.why);
    }
  });

  it('6 what-if: a cache that holds only a few feeds sends most reads to the database', () => {
    for (const seed of SEEDS) {
      const calm = drive(5, seed);
      const r = drive(5, seed, { whatIf: true });
      expect(node(r.snap, 'feed-cache').hitRate).toBeLessThan(0.7);
      expect(node(r.snap, 'feed-cache').hitRate).toBeLessThan(
        node(calm.snap, 'feed-cache').hitRate,
      );
      expect(node(r.snap, 'posts').utilization).toBeGreaterThan(
        node(calm.snap, 'posts').utilization,
      );
      expect(r.session.said).toMatch(/^With room for only 6 feeds/);
      logAt1(seed, '6 what-if', r.session.said);
    }
  });

  it('7: the finished design settles', () => {
    for (const seed of SEEDS) {
      const r = drive(6, seed);
      expect(node(r.snap, 'feed-cache').hitRate).toBeGreaterThanOrEqual(0.85);
      expect(node(r.snap, 'posts').utilization).toBeLessThan(0.6);
      expect(node(r.snap, 'fan-workers').utilization).toBeLessThan(0.5);
      expect(r.session.why).toMatch(/^Final numbers: the feed cache answers \d/);
      logAt1(seed, '7', r.session.why);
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
      // "1 in 100" names the percentile; it is a label, not a result.
      const bare = (t: string) => t.replace(/\{\w+\}/g, '').replaceAll('1 in 100', '');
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
      expect(s.predict?.ask ?? '').not.toMatch(/\d/);
      for (const c of s.predict?.choices ?? []) expect(c).not.toMatch(/\d/);
    }
  });

  it('links only to https pages, six limits and three to five readings', () => {
    const w = Q.steps[Q.steps.length - 1]!.wrapUp!;
    expect(w.cannotShow).toHaveLength(6);
    expect(w.reading.length).toBeGreaterThanOrEqual(3);
    expect(w.reading.length).toBeLessThanOrEqual(5);
    for (const h of [
      ...w.cannotShow.map((c) => c.ref.href),
      ...w.reading.map((r) => r.ref.href),
      ...Q.intro!.quoted.map((q) => q.ref.href),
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
      expect(s.predict.answer).toBeGreaterThanOrEqual(0);
      expect(s.predict.answer).toBeLessThan(s.predict.choices.length);
    }
  });
});
