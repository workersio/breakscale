import { describe, expect, it } from 'vitest';
import { LESSON_BUDGET, namesOf, proveLine, proveOptions, runProve } from './prove';
import { designAt } from './session';
import { FIXTURE_BUDGET, PROVE_FIXTURE } from './verifyFixtures';

/* What Prove it says, from the real search, on a tiny question. */

const SEEDS = [1, 2, 3, 4, 5];

describe('Prove it', () => {
  const [breakStep, holdStep] = PROVE_FIXTURE.steps;

  it('runs a smaller budget than the panel unless the step says otherwise', () => {
    const plain = { label: 'x', goal: { metric: 'doubleCharges', max: 0 } } as const;
    expect(LESSON_BUDGET).toBeLessThan(500);
    expect(proveOptions(plain).budget).toBe(LESSON_BUDGET);
    expect(proveOptions(breakStep!.prove!).budget).toBe(FIXTURE_BUDGET);
  });

  it('breaks a design that charges twice, at seeds 1 to 5, and names the faults', () => {
    for (const seed of SEEDS) {
      const design = { ...designAt(PROVE_FIXTURE, 0), seed };
      const r = runProve(design, breakStep!.prove!);
      expect(r.status, `seed ${seed}`).toBe('broke');
      expect(proveLine(r, namesOf(design))).toMatch(/^Broke it\. [A-Z].*\.$/);
    }
  });

  it('holds with keys at Payments, at seeds 1 to 5, and says how many it tried', () => {
    for (const seed of SEEDS) {
      const design = { ...designAt(PROVE_FIXTURE, 1), seed };
      const r = runProve(design, holdStep!.prove!);
      expect(r.status, `seed ${seed}`).toBe('held');
      expect(proveLine(r, namesOf(design))).toBe(
        `Held across ${FIXTURE_BUDGET} fault schedules.`,
      );
    }
  });

  it('says a design that misses with no faults broke with none', () => {
    expect(
      proveLine(
        {
          status: 'alreadyBroken',
          simMs: 0,
          baseline: { runs: [], worst: {} as never },
        },
        namesOf(designAt(PROVE_FIXTURE, 0)),
      ),
    ).toBe('Broke it with no faults at all.');
  });
});
