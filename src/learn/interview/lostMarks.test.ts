import { describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import { probeValue, setLostAckedReader } from '../exampleTask';
import {
  lostWriteMarks,
  measuresDoubleCharges,
  measuresLostWrites,
} from './learnMarks';
import { LOST_WINDOW_MS, lostAckedAt, lostAckedFound } from './lostWrites';
import { designAt } from './session';
import { LOST_FIXTURE, PROVE_FIXTURE } from './verifyFixtures';

/* The "Lost: N" mark, from the engine's own log. */

const SEEDS = [1, 2, 3, 4, 5];
const step = LOST_FIXTURE.steps[0]!;

function runFor(engine: Engine, ms: number): void {
  for (let t = 0; t < ms; t += 16) engine.advance(16);
}

describe('the Lost mark', () => {
  it('is on a step that counts lost writes, and not on one that does not', () => {
    expect(measuresLostWrites(step)).toBe(true);
    expect(measuresLostWrites(PROVE_FIXTURE.steps[0]!)).toBe(false);
    expect(measuresDoubleCharges(step)).toBe(false);
  });

  it('appears on the store that lost saved writes, and clears once the window passes', () => {
    for (const seed of SEEDS) {
      const topology = designAt(LOST_FIXTURE, 0);
      const engine = new Engine(topology, seed);
      engine.startOpLog();
      setLostAckedReader((s) => lostAckedAt(engine, s.system.timeMs));
      try {
        runFor(engine, 5000);
        let found = lostAckedFound(engine, engine.snapshot().system.timeMs)!;
        expect(found.count, `seed ${seed}`).toBe(0);
        expect(lostWriteMarks(step, 'watch', found, topology)).toBeUndefined();

        engine.recordFailure('orders', 'restart', { downMs: 2000 });
        runFor(engine, 4000);
        const now = engine.snapshot();
        found = lostAckedFound(engine, now.system.timeMs)!;
        expect(found.count, `seed ${seed}`).toBeGreaterThanOrEqual(1);
        expect(found.at).toBe('orders');
        expect(probeValue({ of: 'lostAcked' }, topology, now)).toBe(found.count);
        const marks = lostWriteMarks(step, 'why', found, topology)!;
        expect(marks.get('orders')).toBe(`Lost: ${found.count}`);
        expect(lostWriteMarks(step, 'predict', found, topology)).toBeUndefined();
        expect(lostWriteMarks(step, 'do', found, topology)).toBeUndefined();

        runFor(engine, LOST_WINDOW_MS + 2000);
        found = lostAckedFound(engine, engine.snapshot().system.timeMs)!;
        expect(found.count, `seed ${seed}`).toBe(0);
        expect(lostWriteMarks(step, 'why', found, topology)).toBeUndefined();
      } finally {
        setLostAckedReader(null);
      }
    }
  });

  it('reads nothing without a log, and draws nothing for a part that is gone', () => {
    const topology = designAt(LOST_FIXTURE, 0);
    const engine = new Engine(topology, 1);
    expect(lostAckedFound(engine, 1000)).toBeNull();
    expect(lostWriteMarks(step, 'why', null, topology)).toBeUndefined();
    expect(
      lostWriteMarks(step, 'why', { count: 3, at: 'gone' }, topology),
    ).toBeUndefined();
  });
});
