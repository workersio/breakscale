import { afterEach, describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import type { SimSnapshot, Topology } from '../../sim/types';
import { probeValue, setLostAckedReader } from '../exampleTask';
import { lostWriteMarks } from './learnMarks';
import { lostAckedAt, lostAckedFound } from './lostWrites';
import { namesOf, proveLine, runProve } from './prove';
import {
  acted,
  advanceSession,
  applyChange,
  choose,
  designAt,
  enter,
  type Session,
} from './session';
import { VERIFY_SAVED_THEN_GONE as Q } from './verifySavedThenGone';

/* ------------------------------------------------------------------ *
 * "Saved, then gone", run on the real engine at seeds 1 to 5, driven as a
 * student would: the design opens, the run goes on while they think, the
 * button is pressed, and the session is fed a snapshot ten times a second
 * until it ticks.
 * ------------------------------------------------------------------ */

const SEEDS = [1, 2, 3, 4, 5];
const THINKS = [3500, 6000];
const MAX_WAIT_MS = 8000;
const FRAME_MS = 16;

type Marks = ReadonlyMap<string, string> | undefined;

interface Run {
  readonly session: Session;
  readonly snap: SimSnapshot;
  readonly engine: Engine;
  /** Simulated ms from the button (or the step opening) to the sentence. */
  readonly ms: number;
  /** Marks on the canvas when the step ticked, and while the student was still reading. */
  readonly marksAtTick: Marks;
  readonly marksWhileReading: Marks;
  /** Marks seen while watching, before the sentence. */
  readonly markedBeforeSentence: boolean;
}

function runFor(engine: Engine, ms: number): void {
  for (let t = 0; t < ms; t += FRAME_MS) engine.advance(FRAME_MS);
}

/** As the app does: the log starts the first time a reading asks for it. */
function fresh(topology: Topology, seed: number): Engine {
  const engine = new Engine(topology, seed);
  setLostAckedReader((s) => {
    if (engine.readOpLog() === null) engine.startOpLog();
    return lostAckedAt(engine, s.system.timeMs);
  });
  return engine;
}

afterEach(() => setLostAckedReader(null));

const lostNow = (engine: Engine) =>
  lostAckedFound(engine, engine.snapshot().system.timeMs)?.count ?? -1;

function drive(i: number, seed: number, think: number): Run {
  const step = Q.steps[i]!;
  let topology = designAt(Q, i);
  let engine = fresh(topology, seed);
  const marksOf = (phase: string, snap: SimSnapshot): Marks => {
    if (engine.readOpLog() === null) engine.startOpLog();
    return lostWriteMarks(
      step,
      phase,
      lostAckedFound(engine, snap.system.timeMs),
      topology,
    );
  };
  let s = enter(Q, i);
  const wait = step.act ? think : 0;
  for (let at = 0; at < wait; at += 100) {
    runFor(engine, 100);
    s = advanceSession(s, step, topology, engine.snapshot());
    marksOf(s.phase, engine.snapshot());
  }
  const marksWhileReading = marksOf('watch', engine.snapshot());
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
    s = advanceSession(s, step, topology, snap);
    if (s.phase === 'watch' && marksOf('watch', snap)) markedBeforeSentence = true;
  }
  expect(s.phase, `step ${i} seed ${seed} never ticked`).toBe('why');
  note(`step ${i + 1}`, ms);
  return {
    session: s,
    snap,
    engine,
    ms,
    marksAtTick: marksOf(s.phase, snap),
    marksWhileReading,
    markedBeforeSentence,
  };
}

const WORST = new Map<string, number>();
function note(label: string, ms: number): void {
  WORST.set(label, Math.max(WORST.get(label) ?? 0, ms));
}

describe('Saved, then gone, at seeds 1 to 5', { timeout: 120_000 }, () => {
  it('1: it works, nothing is lost, and nothing is marked', () => {
    for (const seed of SEEDS) {
      const r = drive(0, seed, 0);
      expect(lostNow(r.engine), `seed ${seed}`).toBe(0);
      expect(r.snap.system.errorRate).toBeLessThan(0.01);
      expect(r.snap.system.goodputRps).toBeGreaterThan(60);
      // Saved writes are waiting on disk, which is the risk the lesson is about.
      expect(
        probeValue({ of: 'unsaved', node: 'orders' }, designAt(Q, 0), r.snap),
      ).toBeGreaterThan(0);
      expect(r.marksAtTick).toBeUndefined();
      expect(r.ms, `seed ${seed}`).toBeLessThanOrEqual(MAX_WAIT_MS);
      if (seed === 1) console.log('[1 seed 1]', r.ms, r.session.why);
    }
  });

  it('2: before the button nothing is marked; the restart loses saved orders and marks Orders DB', () => {
    for (const seed of SEEDS) {
      const r = drive(1, seed, 3500);
      expect(r.marksWhileReading, `seed ${seed}`).toBeUndefined();
      expect(r.markedBeforeSentence, `seed ${seed}: mark before the sentence`).toBe(
        true,
      );
      const lost = lostNow(r.engine);
      expect(lost).toBeGreaterThanOrEqual(20);
      // The store's own count and the log's agree.
      expect(
        probeValue({ of: 'lostInCrash', node: 'orders' }, designAt(Q, 1), r.snap),
      ).toBe(lost);
      expect(r.marksAtTick?.get('orders')).toBe(`Lost: ${lost}`);
      expect(r.ms, `seed ${seed}`).toBeLessThanOrEqual(MAX_WAIT_MS);
      if (seed === 1) console.log('[2 seed 1]', r.ms, r.session.why, r.marksAtTick);
    }
  });

  it('3: the mark is lit when the step opens; writing first clears it and loses nothing', () => {
    for (const seed of SEEDS) {
      for (const think of THINKS) {
        const r = drive(2, seed, think);
        expect(
          r.marksWhileReading?.get('orders'),
          `seed ${seed} think ${think}`,
        ).toMatch(/^Lost: \d+$/);
        expect(lostNow(r.engine), `seed ${seed} think ${think}`).toBe(0);
        expect(r.marksAtTick).toBeUndefined();
        // The restart did happen: Orders DB was down and orders failed meanwhile.
        expect(r.session.peaks.failing).toBeGreaterThan(0.5);
        expect(r.ms, `seed ${seed} think ${think}`).toBeLessThanOrEqual(MAX_WAIT_MS);
        if (seed === 1 && think === 3500)
          console.log('[3 seed 1]', r.ms, r.session.why);
      }
    }
  });

  it('3: the same restarts, answering before disk, lose orders again', () => {
    for (const seed of SEEDS) {
      const engine = fresh(designAt(Q, 2), seed);
      engine.startOpLog();
      runFor(engine, 4000);
      expect(lostNow(engine), `seed ${seed}`).toBeGreaterThan(0);
    }
  });

  it('4: Prove it holds across the schedules, at seeds 1 to 5', () => {
    const prove = Q.steps[3]!.prove!;
    expect(prove.goal).toEqual({ metric: 'lostAckedWrites', max: 0 });
    for (const seed of SEEDS) {
      const design = { ...designAt(Q, 3), seed };
      expect(design.faults).toBeUndefined();
      const r = runProve(design, prove);
      expect(r.status, `seed ${seed}`).toBe('held');
      const line = proveLine(r, namesOf(design));
      expect(line).toMatch(/^Held across (all )?\d+ fault schedules( there are)?\.$/);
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
          n.id === 'orders' ? { ...n, config: { ...n.config, flushEveryMs: 1000 } } : n,
        ),
        seed,
      };
      const r = runProve(before, prove);
      expect(r.status, `seed ${seed}`).toBe('broke');
      if (seed === 1) console.log('[4 before seed 1]', proveLine(r, namesOf(before)));
    }
  });

  it('reports the slowest tick of each step', () => {
    console.log('[worst ms]', JSON.stringify([...WORST]));
    for (const [label, ms] of WORST) expect(ms, label).toBeLessThanOrEqual(MAX_WAIT_MS);
  });

  it('points to the challenge that exists', () => {
    expect(Q.steps.at(-1)?.banner).toMatch(/Saved, then gone/);
  });
});
