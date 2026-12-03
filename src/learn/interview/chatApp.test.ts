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
import { CHAT_APP as Q } from './chatApp';
import { saveFirst } from './chatApp.designs';

/* ------------------------------------------------------------------ *
 * The chat app lessons, run on the real engine.
 *
 * Each step is driven the way a student would: the design opens, the run
 * goes on while they think, the button is pressed, and the session is fed
 * a snapshot ten times a second until it ticks. What is asserted is the
 * claim the step teaches, at five seeds.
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

function drive(i: number, seed: number, opts: { whatIf?: boolean } = {}): Run {
  const step = Q.steps[i]!;
  let topology = designAt(Q, i);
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
  it('1: the gateway runs out of connection slots while the chat service stays calm', () => {
    for (const seed of SEEDS) {
      const r = drive(0, seed);
      const p = r.session.peaks;
      expect(node(r.snap, 'gw').maxConnections).toBe(400);
      expect(p.open).toBeGreaterThanOrEqual(380);
      expect(p.refused).toBeGreaterThanOrEqual(5);
      expect(p.chatBusy).toBeLessThan(0.1);
      expect(r.session.why).toMatch(
        /^At the peak, \d+ of 400 connection slots were held/,
      );
      if (seed === 1) console.log('[1 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('1 what-if: holding each connection for less time stops the refusals', () => {
    for (const seed of SEEDS) {
      const before = drive(0, seed);
      const r = drive(0, seed, { whatIf: true });
      expect(node(r.snap, 'gw').connectionRejectRate ?? 0).toBeLessThan(1);
      expect(node(r.snap, 'gw').connectionsOpen ?? 0).toBeLessThan(
        (node(before.snap, 'gw').connectionsOpen ?? 0) * 0.8,
      );
      if (seed === 1) console.log('[1 what-if seed 1]', r.tookMs, 'ms', r.session.said);
    }
  });

  it('1: at the calm pace the same gateway holds everyone', () => {
    for (const seed of SEEDS) {
      const e = new Engine(designAt(Q, 0), seed);
      runFor(e, 12_000);
      const gw = node(e.snapshot(), 'gw');
      expect(gw.connectionsOpen ?? 0).toBeLessThan(300);
      expect(gw.connectionRejectRate ?? 0).toBe(0);
    }
  });

  it('2: a store that answers before it saves holds confirmed messages only in memory', () => {
    for (const seed of SEEDS) {
      const r = drive(1, seed);
      expect(node(r.snap, 'store').unflushedWrites ?? 0).toBeGreaterThanOrEqual(20);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(r.session.why).toMatch(/^The store answers about \d+ messages a second\./);
      if (seed === 1) console.log('[2 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('2 what-if: a crash loses confirmed messages; a store that saves first loses none', () => {
    for (const seed of SEEDS) {
      const r = drive(1, seed, { whatIf: true });
      expect(node(r.snap, 'store').lostInLastCrash ?? 0).toBeGreaterThanOrEqual(20);
      if (seed === 1) console.log('[2 what-if seed 1]', r.tookMs, 'ms', r.session.said);

      // The same crash on a store that saves to disk before it answers.
      const fixed = saveFirst(applyChange(designAt(Q, 1), Q.steps[1]!.act!.change));
      const e = new Engine(fixed, seed);
      runFor(e, 8000);
      e.recordFailure('store', 'restart', { downMs: 2000 });
      runFor(e, 4000);
      expect(node(e.snapshot(), 'store').lostInLastCrash ?? 0).toBe(0);
      expect(node(e.snapshot(), 'store').unflushedWrites ?? 0).toBe(0);
    }
  });

  it('3: one message becomes one delivery per member', () => {
    for (const seed of SEEDS) {
      const r = drive(2, seed);
      const topic = node(r.snap, 'topic');
      const ratio = (topic.publishAmplification ?? 0) / topic.arrivalRate;
      expect(topic.fanout).toBe(5);
      expect(ratio).toBeGreaterThan(4);
      expect(ratio).toBeLessThan(6);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(node(r.snap, 'member1').utilization).toBeLessThan(0.5);
      if (seed === 1) console.log('[3 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('3 what-if: one slow member refuses its own deliveries and the others are untouched', () => {
    for (const seed of SEEDS) {
      const r = drive(2, seed, { whatIf: true });
      expect(node(r.snap, 'member1').shedRate).toBeGreaterThanOrEqual(5);
      for (const id of ['member2', 'member3', 'member4', 'member5'])
        expect(node(r.snap, id).shedRate).toBeLessThan(1);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      if (seed === 1) console.log('[3 what-if seed 1]', r.tookMs, 'ms', r.session.said);
    }
  });

  it('4: without a queue a wave overwhelms the members', () => {
    for (const seed of SEEDS) {
      const e = new Engine(designAt(Q, 3), seed);
      let shed = 0;
      for (let at = 0; at < 22_000; at += 100) {
        runFor(e, 100);
        shed = Math.max(shed, node(e.snapshot(), 'member1').shedRate);
      }
      expect(shed).toBeGreaterThan(5);
    }
  });

  it('4: the queue grows during a wave and then drains, losing nothing', () => {
    for (const seed of SEEDS) {
      const r = drive(3, seed);
      const p = r.session.peaks;
      expect(p.depth).toBeGreaterThanOrEqual(100);
      expect(p.depth).toBeLessThan(4000);
      expect(node(r.snap, 'inbox').queued).toBeLessThan(10);
      expect(p.turned).toBe(0);
      expect(p.failing).toBeLessThan(0.02);
      if (seed === 1) console.log('[4 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('4: past its limit the queue turns messages away', () => {
    for (const seed of SEEDS) {
      const withQueue = applyChange(designAt(Q, 3), Q.steps[3]!.act!.change);
      const t = applyChange(withQueue, {
        kind: 'config',
        node: 'inbox',
        patch: { queueLimit: 60 },
      });
      const e = new Engine(t, seed);
      let shed = 0;
      for (let at = 0; at < 24_000; at += 100) {
        runFor(e, 100);
        shed = Math.max(shed, node(e.snapshot(), 'inbox').shedRate);
      }
      expect(shed).toBeGreaterThan(5);
    }
  });

  it('4 what-if: frozen workers build a backlog that clears when they wake', () => {
    for (const seed of SEEDS) {
      const r = drive(3, seed, { whatIf: true });
      const p = r.session.peaks;
      expect(p.depth).toBeGreaterThanOrEqual(150);
      expect(node(r.snap, 'inbox').queued).toBeLessThan(10);
      expect(p.turned).toBe(0);
      expect(p.failing).toBeLessThan(0.02);
      if (seed === 1) console.log('[4 what-if seed 1]', r.tookMs, 'ms', r.session.said);
    }
  });

  it('5: one hot chat pins one store while the others stay quiet', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed);
      const s = node(r.snap, 'store');
      expect(s.shardUtilization).toHaveLength(4);
      expect(Math.max(...s.shardUtilization)).toBeGreaterThanOrEqual(0.95);
      expect(Math.min(...s.shardUtilization)).toBeLessThan(0.5);
      expect(r.snap.system.errorRate).toBeGreaterThan(0.1);
      if (seed === 1) console.log('[5 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });

  it('5 what-if: more stores do not cool the hot one', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed, { whatIf: true });
      const s = node(r.snap, 'store');
      expect(s.shardUtilization).toHaveLength(8);
      expect(Math.max(...s.shardUtilization)).toBeGreaterThanOrEqual(0.95);
      expect(r.session.said).toMatch(/^With twice as many stores/);
      if (seed === 1) console.log('[5 what-if seed 1]', r.tookMs, 'ms', r.session.said);
    }
  });

  it('6: the finished design settles with the hot chat still open', () => {
    for (const seed of SEEDS) {
      const r = drive(5, seed);
      expect(node(r.snap, 'gw').connectionRejectRate ?? 0).toBeLessThan(1);
      expect(r.session.why).toMatch(/^Final numbers: \d+ of 400 connection slots/);
      if (seed === 1) console.log('[6 seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });
});

describe('the guesses', () => {
  it('name the engine-backed answer in every step', () => {
    const answers = Q.steps.map((s) => s.predict?.choices[s.predict.answer]);
    expect(answers).toEqual([
      'Open connection slots on the gateway',
      'Some, confirmed to the sender but in memory only',
      'Five',
      'It grows, then drains',
      'No, the busy chat still lives on one store',
      undefined,
    ]);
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

  it('links only to https pages, five limits and five readings in the wrap-up', () => {
    const w = Q.steps[Q.steps.length - 1]!.wrapUp!;
    expect(w.cannotShow).toHaveLength(5);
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
    expect(Q.steps[Q.steps.length - 1]!.wrapUp).toBeDefined();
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
