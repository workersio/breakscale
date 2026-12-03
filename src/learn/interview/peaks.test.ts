import { describe, expect, it } from 'vitest';
import { QUESTIONS } from './questions';
import type { Facts } from './types';

/* A fact kept at its highest reading is not what the canvas shows now, so a
   sentence that uses one has to say it is a peak, in plain words. */
const SAYS_PEAK = /\b(at worst|at the peak|at its peak|peak|peaked|at most|up to)\b/i;

describe('a sentence built from a peak fact says it is a peak', () => {
  for (const q of QUESTIONS) {
    it(`${q.id}`, () => {
      const unsaid: string[] = [];
      q.steps.forEach((step, i) => {
        const sentences: readonly (readonly [string, Facts])[] = [
          [step.why, step.facts],
          [step.whatIf?.say ?? '', step.whatIf?.facts ?? {}],
        ];
        for (const [text, facts] of sentences) {
          const holes = [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '');
          const peaked = holes.some((h) => {
            const f = facts[h];
            return f !== undefined && !('first' in f) && f.peak === true;
          });
          if (peaked && !SAYS_PEAK.test(text.replace(/\{\w+\}/g, ''))) {
            unsaid.push(`step ${i + 1}: ${text}`);
          }
        }
      });
      expect(unsaid).toEqual([]);
    });
  }
});
