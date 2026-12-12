import { afterEach, describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import { setDoubleChargeReader } from '../exampleTask';
import { doubleChargesAt } from './doubleCharges';
import { doubleChargeMarks } from './learnMarks';
import { designAt } from './session';
import type { LearnStep } from './types';
import { PROVE_FIXTURE, withConfig } from './verifyFixtures';

/* The double-charge mark on a duplicate-delivery step: nothing retried, the
   network delivered some requests twice, and Payments charged both copies. */

const SEEDS = [1, 2, 3, 4, 5];
const DUP_EDGE = 'api->pay';

const step: LearnStep = {
  id: 'sent-twice',
  name: 'Sent twice',
  banner: 'The network delivers some requests twice.',
  watch: [],
  figs: [],
  facts: { n: { probe: { of: 'doubleCharges' }, as: 'count' } },
  why: '',
};

function runFor(engine: Engine, ms: number): void {
  for (let t = 0; t < ms; t += 16) engine.advance(16);
}

afterEach(() => setDoubleChargeReader(null));

describe('the double-charge mark for duplicate delivery', () => {
  it("sits on the part that takes the payment, with the question's own words", () => {
    for (const seed of SEEDS) {
      // No retries at the API: any second charge is the network's copy.
      const topology = withConfig(designAt(PROVE_FIXTURE, 0), 'api', { retries: 0 });
      const engine = new Engine(topology, seed);
      engine.startOpLog();
      setDoubleChargeReader((s) => doubleChargesAt(engine, s.system.timeMs));
      runFor(engine, 6000);
      let snap = engine.snapshot();
      expect(doubleChargeMarks(step, topology, snap), `seed ${seed}`).toBeUndefined();

      engine.duplicateEdge(DUP_EDGE, 0.25);
      runFor(engine, 8000);
      snap = engine.snapshot();
      const marks = doubleChargeMarks(step, topology, snap, 'Booked twice')!;
      expect(marks.get('pay'), `seed ${seed}`).toMatch(/^Booked twice: [1-9]\d*$/);
      expect(doubleChargeMarks(step, topology, snap)!.get('pay')).toMatch(
        /^Charged twice: [1-9]\d*$/,
      );

      // The cable stops duplicating: the count falls to zero and the mark clears.
      engine.undupEdge(DUP_EDGE);
      runFor(engine, 8000);
      snap = engine.snapshot();
      expect(doubleChargeMarks(step, topology, snap), `seed ${seed}`).toBeUndefined();
    }
  });
});
