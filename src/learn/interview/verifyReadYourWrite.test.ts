import { afterEach, describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import type { SimSnapshot, Topology } from '../../sim/types';
import { setOldReadReader } from '../exampleTask';
import { oldReadMarks } from './learnMarks';
import { oldReadsAt, oldReadsFound } from './oldReads';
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
import { VERIFY_READ_YOUR_WRITE as Q } from './verifyReadYourWrite';

/* ------------------------------------------------------------------ *
 * "Read your own write", run on the real engine at seeds 1 to 5, driven as a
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
  setOldReadReader((s) => {
    if (engine.readOpLog() === null) engine.startOpLog();
    return oldReadsAt(engine, s.system.timeMs);
  });
  return engine;
}

afterEach(() => setOldReadReader(null));

const oldNow = (engine: Engine) => {
  if (engine.readOpLog() === null) engine.startOpLog();
  return oldReadsFound(engine, engine.snapshot().system.timeMs)?.count ?? -1;
};

function drive(i: number, seed: number, think: number): Run {
  const step = Q.steps[i]!;
  let topology = designAt(Q, i);
  let engine = fresh(topology, seed);
  const marksOf = (phase: string, snap: SimSnapshot): Marks => {
    if (engine.readOpLog() === null) engine.startOpLog();
    return oldReadMarks(step, phase, oldReadsFound(engine, snap.system.timeMs));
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

describe('Read your own write, at seeds 1 to 5', { timeout: 120_000 }, () => {
  it('1: it works, no read is old, and nothing is marked', () => {
    for (const seed of SEEDS) {
      const r = drive(0, seed, 0);
      expect(oldNow(r.engine), `seed ${seed}`).toBe(0);
      expect(r.snap.system.errorRate).toBeLessThan(0.01);
      expect(r.snap.system.goodputRps).toBeGreaterThan(250);
      expect(r.marksAtTick).toBeUndefined();
      expect(r.ms, `seed ${seed}`).toBeLessThanOrEqual(MAX_WAIT_MS);
      if (seed === 1) console.log('[1 seed 1]', r.ms, r.session.why);
    }
  });

  it('2: before the button nothing is marked; trailing copies give old reads and mark the set, with nothing failing', () => {
    for (const seed of SEEDS) {
      for (const think of THINKS) {
        const r = drive(1, seed, think);
        expect(r.marksWhileReading, `seed ${seed}`).toBeUndefined();
        expect(r.markedBeforeSentence, `seed ${seed}: mark before the sentence`).toBe(
          true,
        );
        const n = oldNow(r.engine);
        expect(n, `seed ${seed}`).toBeGreaterThanOrEqual(5);
        expect(r.marksAtTick?.get('replicas'), `seed ${seed}`).toMatch(
          /^Old read: \d+$/,
        );
        // The old value comes with no error anywhere.
        expect(r.snap.system.errorRate, `seed ${seed}`).toBeLessThan(0.01);
        expect(r.ms, `seed ${seed} think ${think}`).toBeLessThanOrEqual(MAX_WAIT_MS);
        if (seed === 1 && think === 3500)
          console.log('[2 seed 1]', r.ms, r.session.why, r.marksAtTick);
      }
    }
  });

  it('3: the mark is lit when the step opens; reading from the primary clears it and the copies still carry the rest', () => {
    for (const seed of SEEDS) {
      for (const think of THINKS) {
        const r = drive(2, seed, think);
        expect(
          r.marksWhileReading?.get('replicas'),
          `seed ${seed} think ${think}`,
        ).toMatch(/^Old read: \d+$/);
        expect(oldNow(r.engine), `seed ${seed} think ${think}`).toBe(0);
        expect(r.marksAtTick).toBeUndefined();
        expect(r.snap.system.errorRate).toBeLessThan(0.01);
        expect(r.ms, `seed ${seed} think ${think}`).toBeLessThanOrEqual(MAX_WAIT_MS);
        if (seed === 1 && think === 3500)
          console.log('[3 seed 1]', r.ms, r.session.why);
      }
    }
  });

  it('3: the same design before the fix keeps giving old reads', () => {
    for (const seed of SEEDS) {
      const engine = fresh(designAt(Q, 2), seed);
      engine.startOpLog();
      runFor(engine, 6000);
      expect(oldNow(engine), `seed ${seed}`).toBeGreaterThanOrEqual(5);
    }
  });

  it('4: Prove it holds across the schedules, at seeds 1 to 5', () => {
    const prove = Q.steps[3]!.prove!;
    expect(prove.goal).toEqual({ metric: 'staleReads', max: 0 });
    for (const seed of SEEDS) {
      const design = { ...designAt(Q, 3), seed };
      const r = runProve(design, prove);
      expect(r.status, `seed ${seed}`).toBe('held');
      const line = proveLine(r, namesOf(design));
      expect(line).toMatch(/^Held across (all )?\d+ fault schedules( there are)?\.$/);
      if (seed === 1) console.log('[4 seed 1]', line);
    }
  });

  it('4: the same search breaks the design before the fix', () => {
    const prove = Q.steps[3]!.prove!;
    for (const seed of SEEDS) {
      // Step 3's design: the copies trail, and the fix is not in yet.
      const before = { ...designAt(Q, 2), seed };
      const r = runProve(before, prove);
      expect(r.status, `seed ${seed}`).toBe('alreadyBroken');
      if (seed === 1) console.log('[4 before seed 1]', proveLine(r, namesOf(before)));
    }
  });

  it('reports the slowest tick of each step', () => {
    console.log('[worst ms]', JSON.stringify([...WORST]));
    for (const [label, ms] of WORST) expect(ms, label).toBeLessThanOrEqual(MAX_WAIT_MS);
  });

  it('points to the challenge that exists', () => {
    expect(Q.steps.at(-1)?.banner).toMatch(/Read your own write/);
  });
});
