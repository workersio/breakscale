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
import { VERIFY_CHARGED_TWICE as Q } from './verifyChargedTwice';

/* ------------------------------------------------------------------ *
 * "Charged twice", run on the real engine at seeds 1 to 5, as a student
 * would: the design opens, the run goes on while they think, the button is
 * pressed, and the session is fed a snapshot ten times a second.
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
  readonly waitedMs: number;
  /** The mark on the canvas at the moment the step ticked. */
  readonly marks: ReadonlyMap<string, string> | undefined;
}

function runFor(engine: Engine, ms: number): void {
  for (let t = 0; t < ms; t += FRAME_MS) engine.advance(FRAME_MS);
}

function fresh(topology: Topology, seed: number): Engine {
  const engine = new Engine(topology, seed);
  engine.startOpLog();
  setDoubleChargeReader((s) => doubleChargesAt(engine, s.system.timeMs));
  return engine;
}

afterEach(() => setDoubleChargeReader(null));

function drive(i: number, seed: number, think: number): Run {
  const step = Q.steps[i]!;
  let topology = designAt(Q, i);
  const engine = fresh(topology, seed);
  let s = enter(Q, i);
  for (let at = 0; at < (step.act ? think : 0); at += 100) {
    runFor(engine, 100);
    s = advanceSession(s, step, topology, engine.snapshot());
  }
  if (s.phase === 'predict') s = choose(s, step.predict!.answer);
  if (step.act) {
    const c = step.act.change;
    topology = applyChange(topology, c);
    if (c.kind === 'config') engine.updateNodeConfig(c.node, c.patch);
    s = acted(s);
  }
  let waited = 0;
  let snap = engine.snapshot();
  while (s.phase === 'watch' && waited < 90_000) {
    runFor(engine, 100);
    waited += 100;
    snap = engine.snapshot();
    s = advanceSession(s, step, topology, snap);
  }
  expect(s.phase, `step ${i} seed ${seed} never ticked`).toBe('why');
  return {
    session: s,
    snap,
    topology,
    engine,
    waitedMs: waited,
    marks: doubleChargeMarks(step, topology, snap),
  };
}

const doubles = (r: Run) => doubleChargesAt(r.engine, r.snap.system.timeMs) ?? -1;

describe(
  'Charged twice holds its lesson, at seeds 1 to 5',
  { timeout: 120_000 },
  () => {
    it('is a verification question of four steps, with Prove it last', () => {
      expect(Q.course).toBe('verify');
      expect(Q.id).toBe('verify-charged-twice');
      expect(Q.steps.map((s) => s.id)).toEqual(['works', 'break', 'fix', 'prove']);
      expect(Q.steps[3]!.prove?.goal).toEqual({ metric: 'doubleCharges', max: 0 });
    });

    it('1: it works, and the canvas carries no mark', () => {
      for (const seed of SEEDS) {
        const r = drive(0, seed, 0);
        expect(doubles(r), `seed ${seed}`).toBe(0);
        expect(r.snap.system.errorRate).toBeLessThan(0.01);
        expect(r.waitedMs).toBeLessThanOrEqual(MAX_WAIT_MS);
        expect(doubleChargeMarks(Q.steps[0]!, r.topology, r.snap)).toBeUndefined();
        if (seed === 1) console.log('[1 seed 1]', r.session.why, r.waitedMs);
      }
    });

    it('2: a slower provider charges customers twice and orders barely fail', () => {
      for (const seed of SEEDS) {
        for (const think of THINKS) {
          const r = drive(1, seed, think);
          expect(r.waitedMs, `seed ${seed} think ${think}`).toBeLessThanOrEqual(
            MAX_WAIT_MS,
          );
          expect(doubles(r), `seed ${seed}`).toBeGreaterThanOrEqual(3);
          expect(r.snap.system.errorRate).toBeLessThan(0.05);
          // The mark is on Payments, in the lesson's words, before the sentence.
          expect(r.marks, `seed ${seed}`).toBeDefined();
          expect(
            doubleChargeMarks(Q.steps[1]!, r.topology, r.snap)!.get('pay'),
          ).toMatch(/^Charged twice: [1-9]\d*$/);
          if (seed === 1 && think === 6000)
            console.log('[2 seed 1]', r.session.why, r.waitedMs);
        }
      }
    });

    it('3: keys take it to zero, and the mark clears', () => {
      for (const seed of SEEDS) {
        for (const think of THINKS) {
          // Open step 3 as the student leaves step 2: the slow provider, charging twice.
          const step = Q.steps[2]!;
          let topology = designAt(Q, 2);
          const engine = fresh(topology, seed);
          let s = enter(Q, 2);
          for (let at = 0; at < think; at += 100) {
            runFor(engine, 100);
            s = advanceSession(s, step, topology, engine.snapshot());
          }
          expect(
            doubleChargesAt(engine, engine.snapshot().system.timeMs),
            `seed ${seed}: charging twice before the fix`,
          ).toBeGreaterThanOrEqual(3);
          expect(
            doubleChargeMarks(step, topology, engine.snapshot())?.get('pay'),
          ).toMatch(/^Charged twice: [1-9]\d*$/);
          s = choose(s, step.predict!.answer);
          const c = step.act!.change;
          topology = applyChange(topology, c);
          if (c.kind === 'config') engine.updateNodeConfig(c.node, c.patch);
          s = acted(s);
          let waited = 0;
          let snap = engine.snapshot();
          while (s.phase === 'watch' && waited < 90_000) {
            runFor(engine, 100);
            waited += 100;
            snap = engine.snapshot();
            s = advanceSession(s, step, topology, snap);
          }
          expect(s.phase, `seed ${seed}`).toBe('why');
          expect(waited, `seed ${seed} think ${think}`).toBeLessThanOrEqual(
            MAX_WAIT_MS,
          );
          expect(doubleChargesAt(engine, snap.system.timeMs)).toBe(0);
          expect(doubleChargeMarks(step, topology, snap)).toBeUndefined();
          // The retries still run: keys are what stopped the second charge.
          expect(topology.nodes.find((n) => n.id === 'api')!.config.retries).toBe(2);
          if (seed === 1 && think === 6000) console.log('[3 seed 1]', s.why, waited);
        }
      }
    });

    it('4: the real search holds with keys on, and breaks without them', () => {
      for (const seed of SEEDS) {
        const keyed = { ...designAt(Q, 3), seed };
        const held = runProve(keyed, Q.steps[3]!.prove!);
        expect(held.status, `seed ${seed}`).toBe('held');
        const line = proveLine(held, namesOf(keyed));
        expect(line).toMatch(/^Held across (all )?\d+ fault schedules( there are)?\.$/);
        if (seed === 1) console.log('[4 seed 1]', line);

        // The same search on the design before the fix finds the bug.
        const open = { ...designAt(Q, 1), seed };
        const broke = runProve(open, Q.steps[3]!.prove!);
        expect(['broke', 'alreadyBroken'], `seed ${seed}`).toContain(broke.status);
      }
    });
  },
);
