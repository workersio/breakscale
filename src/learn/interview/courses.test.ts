import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { QUESTIONS, courseOf, questionAfter, questionsIn } from './questions';
import type { Question } from './types';
import { LOST_FIXTURE, PROVE_FIXTURE } from './verifyFixtures';

/* The two courses: a question with no course is design, a question that says
   verify is listed apart, and order within a course is QUESTIONS order. */

const added: Question[] = [PROVE_FIXTURE, LOST_FIXTURE];

describe('courses', () => {
  const original = [...QUESTIONS];
  const design = questionsIn('design');
  beforeEach(() => {
    (QUESTIONS as Question[]).splice(0, QUESTIONS.length, ...design, ...added);
  });
  afterEach(() => {
    (QUESTIONS as Question[]).splice(0, QUESTIONS.length, ...original);
  });

  it('puts a question with no course in design', () => {
    expect(design.every((q) => courseOf(q) === 'design')).toBe(true);
    expect(questionsIn('design').map((q) => q.id)).toEqual(design.map((q) => q.id));
  });

  it('lists the verify questions apart, in QUESTIONS order', () => {
    expect(questionsIn('verify').map((q) => q.id)).toEqual([
      'fixture-prove',
      'fixture-lost',
    ]);
    expect(questionsIn('design')).toHaveLength(design.length);
  });

  it('goes to the next question of the same course, and stops at its end', () => {
    expect(questionAfter('fixture-prove')?.id).toBe('fixture-lost');
    expect(questionAfter('fixture-lost')).toBeUndefined();
    expect(questionAfter(design.at(-1)!.id)).toBeUndefined();
  });

  it('counts a given list, not only the registered one', () => {
    expect(questionsIn('verify', design)).toHaveLength(0);
    expect(questionsIn('verify', added)).toHaveLength(2);
  });
});
