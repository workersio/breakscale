import { describe, expect, it } from 'vitest';
import { BUDGET, templateWords, wordCount } from './budget';
import { QUESTIONS, courseOf } from './questions';
import type { Question } from './types';

/* ------------------------------------------------------------------ *
 * Words are a budget. Each rule is its own case per question, so a
 * question that runs long fails one named line, not the whole course.
 * ------------------------------------------------------------------ */

const EACH = QUESTIONS.map((q) => [q.id, q] as const);

/** The pieces over a limit, as "step-id: 31 words", for a failure to print. */
function over(
  q: Question,
  limit: number,
  pick: (s: Question['steps'][number]) => readonly (string | undefined)[],
  count: (t: string) => number = wordCount,
): string[] {
  const out: string[] = [];
  for (const s of q.steps) {
    for (const t of pick(s)) {
      if (t === undefined) continue;
      const n = count(t);
      if (n > limit) out.push(`${s.id}: ${n} words (max ${limit}): ${t}`);
    }
  }
  return out;
}

describe('the counters', () => {
  it('counts words split on whitespace, and leaves holes out of templates', () => {
    expect(wordCount('  one  two\nthree ')).toBe(3);
    expect(wordCount('')).toBe(0);
    expect(
      templateWords('The cache answers {hit} of clicks, so {db} sees fewer.'),
    ).toBe(8);
  });
});

describe.each(EACH)('word budget of %s', (_id, q) => {
  it('keeps every banner short', () => {
    expect(over(q, BUDGET.banner, (s) => [s.banner])).toEqual([]);
  });

  it('keeps every guess question and choice short', () => {
    expect([
      ...over(q, BUDGET.predictAsk, (s) => [s.predict?.ask]),
      ...over(q, BUDGET.choice, (s) => s.predict?.choices ?? []),
    ]).toEqual([]);
  });

  it('keeps every button label short', () => {
    expect([
      ...over(q, BUDGET.actLabel, (s) => [s.act?.label, s.prove?.label]),
      ...over(q, BUDGET.whatIfLabel, (s) => [s.whatIf?.label]),
    ]).toEqual([]);
  });

  it('keeps every why short, holes not counted', () => {
    expect(over(q, BUDGET.why, (s) => [s.why], templateWords)).toEqual([]);
  });

  it('keeps every what-if sentence short, holes not counted', () => {
    expect(over(q, BUDGET.whatIfSay, (s) => [s.whatIf?.say], templateWords)).toEqual(
      [],
    );
  });

  it('keeps every interviewer line and hint short', () => {
    expect([
      ...over(q, BUDGET.interviewerAsk, (s) => [s.interviewers?.ask]),
      ...over(q, BUDGET.interviewerHint, (s) => [s.interviewers?.hint]),
    ]).toEqual([]);
  });

  it('names every step in three words or fewer', () => {
    expect(over(q, BUDGET.stepName, (s) => [s.name])).toEqual([]);
  });

  it('keeps the question screen to a few short bullets', () => {
    const i = q.intro;
    if (courseOf(q) !== 'design' && !i) return;
    expect(i).toBeDefined();
    expect(i!.does.length).toBeLessThanOrEqual(BUDGET.doesBullets);
    expect(
      i!.does.filter((t) => wordCount(t) > BUDGET.doesWords).map((t) => t),
    ).toEqual([]);
  });

  it('quotes at most two sizes, each short', () => {
    const i = q.intro;
    if (!i) return;
    expect(i.quoted.length).toBeLessThanOrEqual(BUDGET.quotedMax);
    expect(
      i!.quoted.filter((x) => wordCount(x.say) > BUDGET.quotedWords).map((x) => x.say),
    ).toEqual([]);
  });

  it('gives the question screen one short headline', () => {
    if (courseOf(q) !== 'design' && !q.intro) return;
    const h = q.intro?.headline;
    expect(h, 'intro.headline is missing').toBeDefined();
    expect(wordCount(h ?? '')).toBeLessThanOrEqual(BUDGET.headline);
  });

  it('keeps the method and the framing short', () => {
    if (!q.intro) return;
    expect(wordCount(q.intro?.method ?? '')).toBeLessThanOrEqual(BUDGET.method);
    expect(wordCount(q.intro?.framing.say ?? '')).toBeLessThanOrEqual(BUDGET.framing);
  });
});
