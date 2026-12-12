import { describe, expect, it } from 'vitest';
import { PRESETS } from '../sim/presets';
import { CHALLENGES } from '../sim/challenges';
import { INCIDENTS } from '../sim/incidents';
import { LEARNING_PATH, les } from './learningPath';
import { questionById } from '../learn/interview/questions';

const steps = LEARNING_PATH.flatMap((t) => t.steps);

describe('the learning path', () => {
  it('has every example exactly once', () => {
    const ids = steps.filter((s) => s.kind === 'example').map((s) => s.id);
    expect([...ids].sort()).toEqual(PRESETS.map((p) => p.id).sort());
  });

  it('has every challenge exactly once', () => {
    const ids = steps.filter((s) => s.kind === 'challenge').map((s) => s.id);
    expect([...ids].sort()).toEqual(CHALLENGES.map((c) => c.id).sort());
  });

  it('has every real outage exactly once, after every challenge', () => {
    const ids = steps.filter((s) => s.kind === 'incident').map((s) => s.id);
    expect([...ids].sort()).toEqual(INCIDENTS.map((i) => i.id).sort());
    const lastBrief = steps.findLastIndex((s) => s.kind === 'challenge');
    const firstOutage = steps.findIndex((s) => s.kind === 'incident');
    expect(firstOutage).toBeGreaterThan(lastBrief);
  });

  /* A brief is set in an example's system. Meeting the system first is the
     point of the order. */
  it('puts every challenge after the example it is set in', () => {
    const at = new Map(steps.map((s, i) => [`${s.kind}:${s.id}`, i]));
    for (const c of CHALLENGES) {
      const brief = at.get(`challenge:${c.id}`);
      const example = at.get(`example:${c.presetId}`);
      expect(brief, c.id).toBeDefined();
      expect(example, c.presetId).toBeDefined();
      expect(brief!, `${c.id} before ${c.presetId}`).toBeGreaterThan(example!);
    }
  });

  it('says what each step teaches in one short sentence', () => {
    for (const s of steps) {
      expect(s.learn, s.id).toMatch(/^[A-Z].*\.$/);
      expect(s.learn.split('. ').length, s.id).toBe(1);
      expect(s.learn.length, s.id).toBeLessThanOrEqual(72);
      expect(s.learn, s.id).not.toContain('—');
    }
    for (const t of LEARNING_PATH) {
      expect(t.about, t.id).not.toContain('—');
      expect(t.steps.length, t.id).toBeGreaterThan(0);
    }
  });

  it('gives each track a unique id', () => {
    const ids = LEARNING_PATH.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('a lesson step', () => {
  it('is its own kind, with a question id and a line of what it teaches', () => {
    expect(les('some-question', 'Catch a charge made twice.')).toEqual({
      kind: 'lesson',
      id: 'some-question',
      learn: 'Catch a charge made twice.',
    });
  });

  it('names a registered question, once, in the verification course', () => {
    const lessons = steps.filter((s) => s.kind === 'lesson');
    const ids = lessons.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      const q = questionById(id);
      expect(q, id).toBeDefined();
      expect(q?.course, id).toBe('verify');
    }
  });

  it('comes before a challenge, unless it ends the track', () => {
    LEARNING_PATH.forEach((track) => {
      track.steps.forEach((s, i) => {
        if (s.kind !== 'lesson' || i === track.steps.length - 1) return;
        const after = track.steps.slice(i + 1).some((x) => x.kind === 'challenge');
        expect(after, `${s.id} has no challenge after it in ${track.id}`).toBe(true);
      });
    });
  });
});
