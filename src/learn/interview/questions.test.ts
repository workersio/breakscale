import { describe, expect, it } from 'vitest';
import { QUESTIONS, questionAfter, questionById } from './questions';
import type { Question } from './types';

/* ------------------------------------------------------------------ *
 * What every registered question must satisfy, whoever wrote it. Each
 * question's own test file proves its engine claims; this is the shared
 * copy contract, looped over the course.
 * ------------------------------------------------------------------ */

const ORDER = [
  'scale-from-zero',
  'url-shortener',
  'rate-limiter',
  'notification-system',
  'news-feed',
  'chat-app',
  'video-streaming',
  'payment-system',
  'message-queue',
  'hotel-reservation',
];

const textOf = (q: Question): string[] => [
  q.name,
  q.blurb,
  ...q.steps.flatMap((s) => [
    s.name,
    s.banner,
    s.why,
    s.whatIf?.say ?? '',
    s.whatIf?.label ?? '',
    s.predict?.ask ?? '',
    ...(s.predict?.choices ?? []),
    s.act?.label ?? '',
    s.prove?.label ?? '',
    s.interviewers?.ask ?? '',
    s.interviewers?.hint ?? '',
    ...(s.wrapUp?.cannotShow.map((c) => c.say) ?? []),
    ...(s.wrapUp?.reading.map((r) => r.note) ?? []),
  ]),
  ...(q.intro
    ? [
        ...q.intro.does,
        ...q.intro.how.lines,
        ...q.intro.quoted.map((x) => x.say),
        q.intro.method,
        q.intro.framing.say,
      ]
    : []),
];

describe('the course', () => {
  it('lists every question in course order, ids unique', () => {
    expect(QUESTIONS.map((q) => q.id)).toEqual(ORDER);
    expect(new Set(QUESTIONS.map((q) => q.name)).size).toBe(QUESTIONS.length);
  });

  it('finds a question by id and the one after it in order', () => {
    expect(questionById('chat-app')?.name).toBe('Design a chat app');
    expect(questionById('nope')).toBeUndefined();
    expect(questionAfter('scale-from-zero')?.id).toBe('url-shortener');
    expect(questionAfter('news-feed')?.id).toBe('chat-app');
    expect(questionAfter('payment-system')?.id).toBe('message-queue');
    expect(questionAfter('hotel-reservation')).toBeUndefined();
  });
});

describe.each(QUESTIONS.map((q) => [q.id, q] as const))('copy of %s', (_id, q) => {
  it('has a blurb, an intro screen and a wrap-up on the last step', () => {
    expect(q.blurb.length).toBeGreaterThan(10);
    expect(q.intro).toBeDefined();
    expect(q.steps.at(-1)?.wrapUp).toBeDefined();
    expect(q.steps.length).toBeGreaterThanOrEqual(5);
  });

  it('has no em dash or en dash', () => {
    for (const t of textOf(q)) expect(t).not.toMatch(/—|–/);
  });

  it('writes no result number by hand into a why or a what-if', () => {
    // "99 in 100" names the percentile, a label and not a result.
    const bare = (t: string) => t.replace(/\{\w+\}/g, '').replace(/\d+ in 100/g, '');
    for (const s of q.steps) {
      expect(bare(s.why)).not.toMatch(/\d/);
      if (s.whatIf) expect(bare(s.whatIf.say)).not.toMatch(/\d/);
    }
  });

  it('only uses holes that have a fact', () => {
    for (const s of q.steps) {
      for (const [tpl, facts] of [
        [s.why, s.facts],
        [s.whatIf?.say ?? '', s.whatIf?.facts ?? {}],
      ] as const) {
        for (const m of tpl.matchAll(/\{(\w+)\}/g)) expect(facts).toHaveProperty(m[1]!);
      }
    }
  });

  it('labels every quoted figure as a source assumption, with an https link', () => {
    for (const x of q.intro!.quoted) {
      expect(x.by).toMatch(/ (assumes|shows)$/);
      expect(x.ref.href).toMatch(/^https:\/\//);
    }
    expect(q.intro!.how.by.href).toMatch(/^https:\/\//);
    expect(q.intro!.framing.ref.href).toMatch(/^https:\/\//);
  });

  it('links to https pages only, with limits and 3 to 5 readings in the wrap-up', () => {
    const w = q.steps.at(-1)!.wrapUp!;
    expect(w.cannotShow.length).toBeGreaterThanOrEqual(3);
    expect(w.reading.length).toBeGreaterThanOrEqual(3);
    expect(w.reading.length).toBeLessThanOrEqual(5);
    for (const h of [
      ...w.cannotShow.map((c) => c.ref.href),
      ...w.reading.map((r) => r.ref.href),
    ])
      expect(h).toMatch(/^https:\/\//);
  });

  it('gives every step but the wrap-up an interviewer line with a hint', () => {
    for (const s of q.steps.slice(0, -1)) {
      expect(s.interviewers?.ask.length ?? 0).toBeGreaterThan(10);
      expect(s.interviewers?.hint.length ?? 0).toBeGreaterThan(10);
    }
  });

  it('offers two or three choices with a valid right answer', () => {
    for (const s of q.steps) {
      if (!s.predict) continue;
      expect(s.predict.choices.length).toBeGreaterThanOrEqual(2);
      expect(s.predict.choices.length).toBeLessThanOrEqual(3);
      expect(s.predict.answer).toBeGreaterThanOrEqual(0);
      expect(s.predict.answer).toBeLessThan(s.predict.choices.length);
    }
  });

  it('keeps banners short and free of measured figures', () => {
    for (const s of q.steps) expect(s.banner).not.toMatch(/\d/);
  });
});
