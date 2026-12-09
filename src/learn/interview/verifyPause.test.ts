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
  choose,
  designAt,
  enter,
  type Session,
} from './session';
import { VERIFY_PAUSE as Q } from './verifyPause';

/* ------------------------------------------------------------------ *
 * "The pause that lies", run on the real engine at seeds 1 to 5, as a student would
 * drive it: the design opens, the run goes on while they think, the button
 * is pressed, and the session is fed a snapshot ten times a second.
 * ------------------------------------------------------------------ */

const SEEDS = [1, 2, 3, 4, 5];
const MAX_WAIT_MS = 8000;
const FRAME_MS = 16;

interface Run {
  readonly session: Session;
  readonly snap: SimSnapshot;
  readonly topology: Topology;
  readonly engine: Engine;
  /** Simulated ms from the button (or the step opening) to the sentence. */
  readonly waitMs: number;
}

function runFor(engine: Engine, ms: number): void {
  for (let t = 0; t < ms; t += FRAME_MS) engine.advance(FRAME_MS);
}

function fresh(topology: Topology, seed: number): Engine {
  const engine = new Engine(topology, seed);
  // As the app does: the log starts the first time a reading asks for it.
  setDoubleChargeReader((s) => {
    if (engine.readOpLog() === null) engine.startOpLog();
    return doubleChargesAt(engine, s.system.timeMs);
  });
  return engine;
}

afterEach(() => setDoubleChargeReader(null));

function drive(i: number, seed: number, think = 6000): Run {
  const step = Q.steps[i]!;
  let topology = designAt(Q, i);
  let engine = fresh(topology, seed);
  let s = enter(Q, i);
  for (let at = 0; at < think; at += 100) {
    runFor(engine, 100);
    s = advanceSession(s, step, topology, engine.snapshot());
  }
  if (s.phase === 'predict') s = choose(s, step.predict!.answer);
  if (step.act) {
    const c = step.act.change;
    topology = applyChange(topology, c);
    if (c.kind === 'config') engine.updateNodeConfig(c.node, c.patch);
    else engine = fresh(topology, seed);
    s = acted(s);
  }
  let snap = engine.snapshot();
  let waitMs = 0;
  while (s.phase === 'watch' && waitMs < 90_000) {
    runFor(engine, 100);
    waitMs += 100;
    snap = engine.snapshot();
    s = advanceSession(s, step, topology, snap);
  }
  expect(s.phase, `step ${i} seed ${seed} never ticked`).toBe('why');
  return { session: s, snap, topology, engine, waitMs };
}

const charged = (r: Run) => doubleChargesAt(r.engine, r.snap.system.timeMs) ?? -1;

const worst = { v: 0 };
function track(r: Run): void {
  worst.v = Math.max(worst.v, r.waitMs);
}

describe(
  'The pause that lies holds its lesson, at seeds 1 to 5',
  { timeout: 120_000 },
  () => {
    it('1: orders finish, nothing is charged twice, and no mark is drawn', () => {
      for (const seed of SEEDS) {
        for (const think of [0, 3500]) {
          const r = drive(0, seed, think);
          track(r);
          expect(r.snap.system.goodputRps).toBeGreaterThan(80);
          expect(charged(r)).toBe(0);
          expect(doubleChargeMarks(Q.steps[0]!, r.topology, r.snap)).toBeUndefined();
          expect(r.waitMs).toBeLessThanOrEqual(MAX_WAIT_MS);
          if (seed === 1 && think === 0)
            console.log('[1 seed 1]', r.session.why, r.waitMs);
        }
      }
    });

    it('1: the API waits 300 ms and retries, and nothing is paused', () => {
      const t = Q.start();
      const api = t.nodes.find((n) => n.id === 'api')!;
      expect(api.config.timeoutMs).toBe(300);
      expect(api.config.retries).toBeGreaterThan(0);
      expect(t.faults ?? []).toEqual([]);
    });

    it('2: no mark and no pause before the button', () => {
      for (const seed of SEEDS) {
        const topology = designAt(Q, 1);
        const engine = fresh(topology, seed);
        runFor(engine, 400);
        expect(
          doubleChargeMarks(Q.steps[1]!, topology, engine.snapshot()),
        ).toBeUndefined();
        expect(topology.faults ?? []).toEqual([]);
      }
    });

    it('2: Payments freezes, cards are charged twice, orders barely fail, the mark lights', () => {
      for (const seed of SEEDS) {
        const r = drive(1, seed);
        track(r);
        expect(charged(r), `seed ${seed}`).toBeGreaterThanOrEqual(5);
        expect(r.session.peaks.failing ?? 0).toBeLessThan(5);
        expect(r.topology.faults?.[0]).toMatchObject({ kind: 'pause', nodeId: 'pay' });
        const marks = doubleChargeMarks(Q.steps[1]!, r.topology, r.snap)!;
        expect(marks.get('pay')).toBe(`Charged twice: ${charged(r)}`);
        expect(r.waitMs).toBeLessThanOrEqual(MAX_WAIT_MS);
        if (seed === 1) console.log('[2 seed 1]', r.session.why, r.waitMs);
      }
    });

    it('2: without the pauses, the same retries charge nobody twice', () => {
      for (const seed of SEEDS) {
        const engine = fresh(designAt(Q, 1), seed);
        engine.startOpLog();
        runFor(engine, 20_000);
        expect(
          doubleChargesAt(engine, engine.snapshot().system.timeMs),
          `seed ${seed}`,
        ).toBe(0);
      }
    });

    it('3: keys at Payments clear the mark while it keeps freezing', () => {
      for (const seed of SEEDS) {
        for (const think of [3500, 6000]) {
          const r = drive(2, seed, think);
          track(r);
          expect(
            r.session.peaks.was ?? 0,
            `seed ${seed} think ${think}`,
          ).toBeGreaterThanOrEqual(1);
          expect(charged(r), `seed ${seed}`).toBe(0);
          expect(r.topology.faults?.[0]).toMatchObject({ kind: 'pause' });
          expect(doubleChargeMarks(Q.steps[2]!, r.topology, r.snap)).toBeUndefined();
          expect(r.waitMs).toBeLessThanOrEqual(MAX_WAIT_MS);
          if (seed === 1 && think === 6000)
            console.log('[3 seed 1]', r.session.why, r.waitMs);
        }
      }
    });

    it('3: the mark is drawn before the fix, from the design the step opens on', () => {
      for (const seed of SEEDS) {
        const topology = designAt(Q, 2);
        const engine = fresh(topology, seed);
        let ses = enter(Q, 2);
        for (let at = 0; at < 6000; at += 100) {
          runFor(engine, 100);
          ses = advanceSession(ses, Q.steps[2]!, topology, engine.snapshot());
          doubleChargeMarks(Q.steps[2]!, topology, engine.snapshot());
        }
        expect(
          doubleChargeMarks(Q.steps[2]!, topology, engine.snapshot())?.has('pay'),
          `seed ${seed}`,
        ).toBe(true);
      }
    });

    it('4: Prove it holds with keys at Payments, and says how many it tried', () => {
      const prove = Q.steps[3]!.prove!;
      for (const seed of SEEDS) {
        const design = { ...designAt(Q, 3), seed };
        const r = runProve(design, prove);
        expect(r.status, `seed ${seed}`).toBe('held');
        const line = proveLine(r, namesOf(design));
        expect(line).toMatch(/^Held across (all )?\d+ fault schedules( there are)?\.$/);
        if (seed === 1) console.log('[4 seed 1]', line);
      }
    });

    it('4: the same search breaks the design before keys', () => {
      const prove = Q.steps[3]!.prove!;
      for (const seed of SEEDS) {
        const design = { ...designAt(Q, 2), seed };
        const r = runProve(design, prove);
        expect(r.status, `seed ${seed}`).not.toBe('held');
        if (seed === 1)
          console.log('[4 before keys seed 1]', proveLine(r, namesOf(design)));
      }
    });

    it('ends with a wrap-up and points to the challenge', () => {
      const last = Q.steps.at(-1)!;
      expect(last.wrapUp).toBeDefined();
      expect(last.banner).toMatch(/Charged twice/);
      console.log('[worst tick ms]', worst.v);
    });
  },
);
