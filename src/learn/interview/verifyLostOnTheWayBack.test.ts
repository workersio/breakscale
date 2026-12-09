import { afterEach, describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import type { SimSnapshot, Topology } from '../../sim/types';
import { setDoubleChargeReader } from '../exampleTask';
import { doubleChargesAt } from './doubleCharges';
import { doubleChargeMarks } from './learnMarks';
import { namesOf, proveLine, runProve } from './prove';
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
import { VERIFY_LOST_ON_THE_WAY_BACK as Q } from './verifyLostOnTheWayBack';

/* ------------------------------------------------------------------ *
 * "Lost on the way back", run on the real engine at seeds 1 to 5, driven
 * as a student would: the design opens, the run goes on while they think,
 * the button is pressed, and the session is fed a snapshot ten times a
 * second until it ticks.
 * ------------------------------------------------------------------ */

const SEEDS = [1, 2, 3, 4, 5];
const THINKS = [3500, 6000];
const MAX_WAIT_MS = 8000;
const FRAME_MS = 16;

interface Run {
  readonly session: Session;
  readonly snap: SimSnapshot;
  readonly topology: Topology;
  readonly engine: Engine;
  /** Simulated ms from the button (or the step opening) to the sentence. */
  readonly ms: number;
  /** Marks on the canvas when the step ticked, and while the student was still reading. */
  readonly marksAtTick: ReadonlyMap<string, string> | undefined;
  readonly marksWhileReading: ReadonlyMap<string, string> | undefined;
  /** Marks seen while watching, before the sentence. */
  readonly markedBeforeSentence: boolean;
}

function runFor(engine: Engine, ms: number): void {
  for (let t = 0; t < ms; t += FRAME_MS) engine.advance(FRAME_MS);
}

function fresh(topology: Topology, seed: number): Engine {
  const engine = new Engine(topology, seed);
  setDoubleChargeReader((s) => {
    if (engine.readOpLog() === null) engine.startOpLog();
    return doubleChargesAt(engine, s.system.timeMs);
  });
  return engine;
}

afterEach(() => setDoubleChargeReader(null));

const marksOf = (i: number, topology: Topology, snap: SimSnapshot) =>
  doubleChargeMarks(Q.steps[i]!, topology, snap);

function drive(i: number, seed: number, think: number, whatIf = false): Run {
  const step = Q.steps[i]!;
  let topology = designAt(Q, i);
  let engine = fresh(topology, seed);
  let s = enter(Q, i);
  const wait = step.act ? think : 0;
  for (let at = 0; at < wait; at += 100) {
    runFor(engine, 100);
    s = advanceSession(s, step, topology, engine.snapshot());
    // The canvas reads the marks every frame, which is what starts the log.
    marksOf(i, topology, engine.snapshot());
  }
  const marksWhileReading = marksOf(i, topology, engine.snapshot());
  if (s.phase === 'predict') s = choose(s, step.predict?.answer ?? 0);
  if (step.act) {
    const c = step.act.change;
    topology = applyChange(topology, c);
    if (c.kind === 'config') engine.updateNodeConfig(c.node, c.patch);
    else engine = fresh(topology, seed);
    s = acted(s);
  }
  let snap = engine.snapshot();
  let ms = 0;
  let markedBeforeSentence = false;
  while (s.phase === 'watch' && ms < 90_000) {
    runFor(engine, 100);
    ms += 100;
    snap = engine.snapshot();
    const before = s.phase;
    s = advanceSession(s, step, topology, snap);
    if (before === 'watch' && s.phase === 'watch' && marksOf(i, topology, snap)) {
      markedBeforeSentence = true;
    }
  }
  expect(s.phase, `step ${i} seed ${seed} never ticked`).toBe('why');
  note(`step ${i + 1}`, ms);
  const done: Run = {
    session: s,
    snap,
    topology,
    engine,
    ms,
    marksAtTick: marksOf(i, topology, snap),
    marksWhileReading,
    markedBeforeSentence,
  };
  if (!whatIf) return done;

  const w = step.whatIf!;
  engine.updateNodeConfig(w.node, w.patch!);
  topology = applyChange(topology, { kind: 'config', node: w.node, patch: w.patch! });
  s = asked(s);
  ms = 0;
  while (s.phase === 'ask' && ms < 90_000) {
    runFor(engine, 100);
    ms += 100;
    snap = engine.snapshot();
    s = advanceSession(s, step, topology, snap);
  }
  expect(s.phase, `what-if ${i} seed ${seed} never ticked`).toBe('asked');
  note(`step ${i + 1} what-if`, ms);
  return {
    ...done,
    session: s,
    snap,
    topology,
    ms,
    marksAtTick: marksOf(i, topology, snap),
  };
}

const WORST = new Map<string, number>();
function note(label: string, ms: number): void {
  WORST.set(label, Math.max(WORST.get(label) ?? 0, ms));
}

const charged = (r: Run) => doubleChargesAt(r.engine, r.snap.system.timeMs) ?? -1;

describe('Lost on the way back, at seeds 1 to 5', () => {
  it('1: it works, nothing is charged twice, and nothing is marked', () => {
    for (const seed of SEEDS) {
      const r = drive(0, seed, 0);
      expect(charged(r), `seed ${seed}`).toBe(0);
      expect(r.snap.system.errorRate).toBeLessThan(0.01);
      expect(r.snap.system.goodputRps).toBeGreaterThan(60);
      expect(r.marksAtTick).toBeUndefined();
      expect(r.ms, `seed ${seed}`).toBeLessThanOrEqual(MAX_WAIT_MS);
      if (seed === 1) console.log('[1 seed 1]', r.ms, r.session.why);
    }
  });

  it('2: before the button nothing is marked; cutting the way back charges twice', () => {
    for (const seed of SEEDS) {
      const r = drive(1, seed, 3500);
      expect(r.marksWhileReading, `seed ${seed}`).toBeUndefined();
      expect(r.markedBeforeSentence, `seed ${seed}: mark before the sentence`).toBe(
        true,
      );
      expect(charged(r)).toBeGreaterThanOrEqual(20);
      // The dashboards stay green: far fewer orders fail than were charged twice.
      expect(r.snap.system.errorRate).toBeLessThan(0.1);
      const mark = r.marksAtTick?.get('pay');
      expect(mark).toMatch(/^Charged twice: \d+$/);
      expect(r.ms, `seed ${seed}`).toBeLessThanOrEqual(MAX_WAIT_MS);
      if (seed === 1) console.log('[2 seed 1]', r.ms, r.session.why, mark);
    }
  });

  it('2 what-if: keys on the API do not stop it', () => {
    for (const seed of SEEDS) {
      for (const think of THINKS) {
        const r = drive(1, seed, think, true);
        expect(charged(r), `seed ${seed}`).toBeGreaterThanOrEqual(20);
        expect(r.marksAtTick?.get('pay')).toMatch(/^Charged twice: /);
        expect(r.ms, `seed ${seed}`).toBeLessThanOrEqual(MAX_WAIT_MS);
        if (seed === 1 && think === 3500)
          console.log('[2 what-if seed 1]', r.ms, r.session.said);
      }
    }
  });

  it('3: the mark is lit when the step opens, keys at Payments clear it', () => {
    for (const seed of SEEDS) {
      for (const think of THINKS) {
        const r = drive(2, seed, think);
        expect(r.marksWhileReading?.get('pay'), `seed ${seed} think ${think}`).toMatch(
          /^Charged twice: /,
        );
        expect(charged(r)).toBe(0);
        expect(r.marksAtTick).toBeUndefined();
        // The cut is still happening, so some orders still fail, but most finish.
        expect(r.snap.system.errorRate).toBeLessThan(0.3);
        expect(r.ms, `seed ${seed} think ${think}`).toBeLessThanOrEqual(MAX_WAIT_MS);
        if (seed === 1 && think === 3500)
          console.log('[3 seed 1]', r.ms, r.session.why);
      }
    }
  });

  it('3: without keys at Payments the same run charges twice again', () => {
    for (const seed of SEEDS) {
      const engine = fresh(designAt(Q, 2), seed);
      engine.startOpLog();
      runFor(engine, 12_000);
      expect(doubleChargesAt(engine, engine.snapshot().system.timeMs)).toBeGreaterThan(
        0,
      );
    }
  });

  it('4: Prove it holds across the schedules, at seeds 1 to 5', () => {
    const prove = Q.steps[3]!.prove!;
    expect(prove.goal).toEqual({ metric: 'doubleCharges', max: 0 });
    for (const seed of SEEDS) {
      const design = { ...designAt(Q, 3), seed };
      expect(design.faults).toBeUndefined();
      const r = runProve(design, prove);
      expect(r.status, `seed ${seed}`).toBe('held');
      const line = proveLine(r, namesOf(design));
      expect(line).toMatch(/^Held across \d+ fault schedules\.$/);
      if (seed === 1) console.log('[4 seed 1]', line);
    }
  });

  it('4: the same search breaks the design before the fix, and says how', () => {
    const prove = Q.steps[3]!.prove!;
    for (const seed of SEEDS) {
      const { nodes, edges } = designAt(Q, 3);
      const before: Topology = {
        edges,
        nodes: nodes.map((n) =>
          n.id === 'pay' ? { ...n, config: { ...n.config, idempotencyKeys: 0 } } : n,
        ),
        seed,
      };
      const r = runProve(before, prove);
      expect(r.status, `seed ${seed}`).toBe('broke');
      if (seed === 1) console.log('[4 before seed 1]', proveLine(r, namesOf(before)));
    }
  });

  it('5: with keys at Payments the cut goes on and nobody is charged twice', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed, 0);
      expect(charged(r), `seed ${seed}`).toBe(0);
      expect(r.ms, `seed ${seed}`).toBeLessThanOrEqual(MAX_WAIT_MS);
      if (seed === 1) console.log('[5 seed 1]', r.ms, r.session.why);
    }
  });

  it('reports the slowest tick of each step', () => {
    console.log('[worst ms]', JSON.stringify([...WORST]));
    for (const [label, ms] of WORST) expect(ms, label).toBeLessThanOrEqual(MAX_WAIT_MS);
  });

  it('points to the challenge that exists', () => {
    expect(Q.steps.at(-1)?.banner).toMatch(/Lost on the way back/);
  });
});
