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
import { VERIFY_FIND_THE_BREAK as Q } from './verifyFindTheBreak';
import { CABLE, COPY_RATE } from './verifyFindTheBreak.designs';

/* ------------------------------------------------------------------ *
 * "Find the break", run on the real engine at seeds 1 to 5, as a student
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
  readonly waitedMs: number;
}

function runFor(engine: Engine, ms: number): void {
  for (let t = 0; t < ms; t += FRAME_MS) engine.advance(FRAME_MS);
}

function fresh(topology: Topology, seed: number): Engine {
  const engine = new Engine({ ...topology, seed }, seed);
  engine.startOpLog();
  setDoubleChargeReader((s) => doubleChargesAt(engine, s.system.timeMs));
  return engine;
}

afterEach(() => setDoubleChargeReader(null));

const doubles = (r: { engine: Engine; snap: SimSnapshot }) =>
  doubleChargesAt(r.engine, r.snap.system.timeMs) ?? -1;

/** Open step i as the student leaves the one before, think, press the button, wait for the sentence. */
function drive(i: number, seed: number, think: number): Run & { quietBefore: boolean } {
  const step = Q.steps[i]!;
  let topology = designAt(Q, i);
  let engine = fresh(topology, seed);
  let s = enter(Q, i);
  let snap = engine.snapshot();
  for (let at = 0; at < think; at += 100) {
    runFor(engine, 100);
    snap = engine.snapshot();
    s = advanceSession(s, step, topology, snap);
  }
  // Read before the button: the reader follows the newest engine.
  const quietBefore = doubleChargeMarks(step, topology, snap) === undefined;
  if (s.phase === 'predict') s = choose(s, step.predict!.answer);
  const c = step.act!.change;
  topology = applyChange(topology, c);
  if (c.kind === 'config') engine.updateNodeConfig(c.node, c.patch);
  else engine = fresh(topology, seed);
  s = acted(s);
  let waited = 0;
  snap = engine.snapshot();
  while (s.phase === 'watch' && waited < 90_000) {
    runFor(engine, 100);
    waited += 100;
    snap = engine.snapshot();
    s = advanceSession(s, step, topology, snap);
  }
  expect(s.phase, `step ${i} seed ${seed} never ticked`).toBe('why');
  return { session: s, snap, topology, engine, waitedMs: waited, quietBefore };
}

describe(
  'Find the break holds its lesson, at seeds 1 to 5',
  { timeout: 120_000 },
  () => {
    it('is a verification question of five steps, with the search on two', () => {
      expect(Q.course).toBe('verify');
      expect(Q.id).toBe('verify-find-the-break');
      expect(Q.steps.map((s) => s.id)).toEqual([
        'looks-fine',
        'search',
        'replay',
        'fix',
        'prove-again',
      ]);
      expect(Q.steps[1]!.prove?.goal).toEqual({ metric: 'doubleCharges', max: 0 });
      expect(Q.steps[4]!.prove?.goal).toEqual({ metric: 'doubleCharges', max: 0 });
    });

    it('1: it looks healthy, and the canvas carries no mark', () => {
      for (const seed of SEEDS) {
        const topology = designAt(Q, 0);
        expect(topology.nodes.find((n) => n.id === 'api')!.config.idempotencyKeys).toBe(
          1,
        );
        expect(
          topology.nodes.find((n) => n.id === 'pay')!.config.idempotencyKeys,
        ).toBeUndefined();
        const engine = fresh(topology, seed);
        let s = enter(Q, 0);
        let waited = 0;
        let snap = engine.snapshot();
        while (s.phase === 'watch' && waited < 90_000) {
          runFor(engine, 100);
          waited += 100;
          snap = engine.snapshot();
          s = advanceSession(s, Q.steps[0]!, topology, snap);
        }
        expect(s.phase).toBe('why');
        expect(waited, `seed ${seed}`).toBeLessThanOrEqual(MAX_WAIT_MS);
        expect(doubles({ engine, snap }), `seed ${seed}`).toBe(0);
        expect(snap.system.errorRate).toBeLessThan(0.01);
        expect(doubleChargeMarks(Q.steps[0]!, topology, snap)).toBeUndefined();
        if (seed === 1) console.log('[1 seed 1]', s.why, waited);
      }
    });

    it('2: the search breaks it with a copy delivered twice, and holds without faults first', () => {
      for (const seed of SEEDS) {
        const design = { ...designAt(Q, 1), seed };
        const r = runProve(design, Q.steps[1]!.prove!);
        expect(r.status, `seed ${seed}`).toBe('broke');
        if (r.status !== 'broke') continue;
        const line = proveLine(r, namesOf(design));
        expect(line, `seed ${seed}`).toMatch(/^Broke it\. .*repeated/);
        // The break the replay plays: one copy-delivery fault on Checkout API to Payments.
        expect(r.attacks, `seed ${seed}`).toHaveLength(1);
        const a = r.attacks[0]!;
        expect(a.kind).toBe('duplicate');
        expect(a.target).toBe(CABLE);
        expect((a as { rate: number }).rate).toBe(COPY_RATE);
        if (seed === 1) console.log('[2 seed 1]', line);
      }
    });

    it('3: the replay charges customers twice and the mark lights before the sentence', () => {
      for (const seed of SEEDS) {
        for (const think of THINKS) {
          const r = drive(2, seed, think);
          expect(r.waitedMs, `seed ${seed} think ${think}`).toBeLessThanOrEqual(
            MAX_WAIT_MS,
          );
          expect(doubles(r), `seed ${seed}`).toBeGreaterThanOrEqual(2);
          expect(r.snap.system.errorRate).toBeLessThan(0.05);
          expect(
            doubleChargeMarks(Q.steps[2]!, r.topology, r.snap)!.get('pay'),
          ).toMatch(/^Charged twice: [1-9]\d*$/);
          // Before the button the canvas is quiet.
          expect(r.quietBefore, `seed ${seed}`).toBe(true);
          if (seed === 1 && think === 6000)
            console.log('[3 seed 1]', r.session.why, r.waitedMs);
        }
      }
    });

    it('4: keys at Payments take it to zero while the copies still arrive, and the mark clears', () => {
      for (const seed of SEEDS) {
        for (const think of THINKS) {
          // Open step 4 as the student leaves step 3: the copies arriving, charging twice.
          const step = Q.steps[3]!;
          let topology = designAt(Q, 3);
          const engine = fresh(topology, seed);
          let s = enter(Q, 3);
          for (let at = 0; at < think; at += 100) {
            runFor(engine, 100);
            s = advanceSession(s, step, topology, engine.snapshot());
          }
          expect(
            doubleChargesAt(engine, engine.snapshot().system.timeMs),
            `seed ${seed}: charging twice before the fix`,
          ).toBeGreaterThanOrEqual(1);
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
          // The copies still arrive: the fault is still on the cable.
          expect(topology.faults?.some((f) => f.action === 'duplicate')).toBe(true);
          expect(
            topology.nodes.find((n) => n.id === 'pay')!.config.idempotencyKeys,
          ).toBe(1);
          if (seed === 1 && think === 6000) console.log('[4 seed 1]', s.why, waited);
        }
      }
    });

    it('5: the same search holds once Payments has keys', () => {
      for (const seed of SEEDS) {
        const keyed = { ...designAt(Q, 4), seed };
        const held = runProve(keyed, Q.steps[4]!.prove!);
        expect(held.status, `seed ${seed}`).toBe('held');
        const line = proveLine(held, namesOf(keyed));
        expect(line).toMatch(/^Held across (all )?\d+ fault schedules( there are)?\.$/);
        if (seed === 1) console.log('[5 seed 1]', line);
      }
    });
  },
);
