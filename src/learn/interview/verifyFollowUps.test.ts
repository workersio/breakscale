import { describe, expect, it } from 'vitest';
import { QUESTIONS, questionsIn } from './questions';
import { namesOf, proveLine, proveMark, runProve } from './prove';
import { designAt, enter, proved } from './session';
import { VERIFY_FIND_THE_BREAK as FIND } from './verifyFindTheBreak';

/* The verification course's shared promises: a "from" figure is the one the
   student was just shown, no lesson canvas carries the example's note, and a
   break the search finds is drawn where it bites. */

const verify = questionsIn('verify').filter((q) => QUESTIONS.includes(q));

describe('the verification course', { timeout: 120_000 }, () => {
  it('every "from" figure names a peak fact in the step before', () => {
    for (const q of verify)
      q.steps.forEach((step, i) => {
        for (const [name, fact] of Object.entries(step.facts)) {
          if ('first' in fact || !fact.before) continue;
          const from = fact.carry;
          expect(from, `${q.id} ${step.id}.${name}`).toBeDefined();
          const prev = q.steps[i - 1]?.facts[from ?? ''];
          expect(
            prev && !('first' in prev) && prev.peak,
            `${q.id} ${step.id}.${name}`,
          ).toBe(true);
        }
      });
  });

  it('a lesson canvas carries no written note, which would name the answer', () => {
    for (const q of verify)
      for (let i = 0; i < q.steps.length; i++)
        expect(designAt(q, i).annotations, `${q.id} step ${i}`).toBeUndefined();
  });

  it("a step opened right after another starts from that step's figure, and keeps it on a restart", () => {
    const q = FIND;
    const fix = q.steps.findIndex((s) => s.id === 'fix');
    const replay = enter(q, fix - 1);
    const shown = { ...replay, peaks: { n: 7 } };
    const opened = enter(q, fix, shown);
    expect(opened.lead.was).toBe(7);
    expect(enter(q, fix, opened).lead.was).toBe(7);
    expect(enter(q, fix).lead.was).toBeUndefined();
  });

  it('draws a break the search found, in plain words, at seeds 1 to 5', () => {
    const search = FIND.steps.find((s) => s.id === 'search')!;
    for (const seed of [1, 2, 3, 4, 5]) {
      const design = { ...designAt(FIND, 1), seed };
      const r = runProve(design, search.prove!);
      expect(r.status, `seed ${seed}`).toBe('broke');
      const line = proveLine(r, namesOf(design));
      expect(line, `seed ${seed}`).toMatch(/the network repeated \d+ in 100 requests/);
      const mark = proveMark(r, design);
      expect(mark?.text, `seed ${seed}`).toBe('Repeated here');
      expect(design.nodes.some((n) => n.id === mark?.node)).toBe(true);
      const s = proved({ ...enter(FIND, 1), phase: 'prove' }, line, mark);
      expect(s.found).toEqual(mark);
    }
  });
});
