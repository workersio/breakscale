// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from '../../App';
import { LEARNING_PATH, les } from '../../content/learningPath';
import type { PathStep } from '../../content/learningPath';
import { TOUR_KEY } from '../tourSteps';
import { LEARN_KEY } from './progress';
import { QUESTIONS, courseOf, questionsIn } from './questions';
import { designAt } from './session';
import { namesOf, proveLine, runProve } from './prove';
import type { Question } from './types';
import { LOST_FIXTURE, PROVE_FIXTURE } from './verifyFixtures';

/**
 * The verification course in the whole app: the picker's two sections, the
 * menu item, the welcome line, a Prove it step run on the real search, and
 * the Lost mark, all pressed the way a student presses them. Two tiny
 * questions are registered while these run.
 */

class FakePointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
  isPrimary: boolean;
  constructor(
    type: string,
    init: MouseEventInit & { pointerId?: number; pointerType?: string } = {},
  ) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? 'mouse';
    this.isPrimary = true;
  }
}

let container: HTMLDivElement;
let root: Root;
/* The real verify lessons are set aside while these tests run, so the picker
   holds the design course and the two fixtures only. */
const original: readonly Question[] = [...QUESTIONS];
const designCount = original.filter((q) => courseOf(q) === 'design').length;

function mount(): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<App />));
}

function press(el: Element): void {
  const at = { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 5 };
  act(() => {
    el.dispatchEvent(
      new FakePointerEvent('pointerdown', { ...at, buttons: 1, pointerType: 'touch' }),
    );
    el.dispatchEvent(new MouseEvent('mousedown', { ...at, buttons: 1 }));
  });
  act(() => {
    el.dispatchEvent(
      new FakePointerEvent('pointerup', { ...at, buttons: 0, pointerType: 'touch' }),
    );
    el.dispatchEvent(new MouseEvent('mouseup', { ...at, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('click', { ...at, buttons: 0, detail: 1 }));
  });
}

function button(name: string): HTMLButtonElement {
  const el = [
    ...document.querySelectorAll<HTMLButtonElement>('button, [role="menuitem"]'),
  ].find(
    (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
  );
  if (!el) throw new Error(`no button ${name}`);
  return el as HTMLButtonElement;
}

const card = () => document.querySelector<HTMLElement>('.learn-card');
const why = () =>
  card()?.querySelector('.learn-why:not(.learn-said)')?.textContent ?? '';
const said = () => card()?.querySelector('.learn-said')?.textContent ?? '';
const next = () => card()!.querySelector<HTMLButtonElement>('.learn-next')!;
const mark = () =>
  document.querySelector<SVGTextElement>('.cv-violation-text')?.textContent ?? null;

function runUntil(done: () => boolean, seconds: number): void {
  for (let i = 0; i < seconds * 10 && !done(); i += 1) {
    act(() => {
      vi.advanceTimersByTime(100);
    });
  }
}

const scrolled: Element[] = [];
const registered: Question[] = [PROVE_FIXTURE, LOST_FIXTURE];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  vi.useFakeTimers();
  vi.stubGlobal('PointerEvent', FakePointerEvent);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('offline'))),
  );
  scrolled.length = 0;
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this);
  };
  (QUESTIONS as Question[]).splice(
    0,
    QUESTIONS.length,
    ...questionsIn('design'),
    ...registered,
  );
  localStorage.clear();
  localStorage.setItem(TOUR_KEY, '1');
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  if (container?.isConnected) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
  (QUESTIONS as Question[]).splice(0, QUESTIONS.length, ...original);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const section = (course: string) =>
  document.querySelector<HTMLElement>(`.lp-course[data-course="${course}"]`)!;
const menu = () =>
  press(document.querySelector<HTMLElement>('[aria-haspopup="menu"]')!);

describe('the picker has one section per course', { timeout: 30_000 }, () => {
  it('lists each course apart, each with its own progress', () => {
    localStorage.setItem(
      LEARN_KEY,
      JSON.stringify({
        steps: {},
        done: ['scale-from-zero', 'fixture-prove'],
        startDismissed: true,
      }),
    );
    mount();
    menu();
    press(button('Learn system design'));
    const design = section('design');
    const verify = section('verify');
    expect(design.querySelector('h3')?.textContent).toBe('Learn system design');
    expect(verify.querySelector('h3')?.textContent).toBe('Learn verification');
    expect(design.querySelector('.lp-progress')?.textContent).toBe(
      `1 of ${designCount} done`,
    );
    expect(verify.querySelector('.lp-progress')?.textContent).toBe('1 of 2 done');
    expect(design.querySelectorAll('.lp-step')).toHaveLength(designCount);
    expect(
      [...verify.querySelectorAll('.lp-step-title')].map((e) => e.textContent),
    ).toEqual(questionsIn('verify').map((q) => q.name));
    const bar = (s: HTMLElement) => s.querySelector('[role="progressbar"]')!;
    expect(bar(design).getAttribute('aria-valuemax')).toBe(String(designCount));
    expect(bar(verify).getAttribute('aria-valuenow')).toBe('1');
    expect(bar(verify).getAttribute('aria-valuemax')).toBe('2');
  });

  it('numbers each course from one, and opens a verify question', () => {
    mount();
    menu();
    press(button('Learn verification'));
    press(button('Start question 2, Fixture: saved, then gone'));
    expect(card()).not.toBeNull();
    expect(card()!.textContent).toContain('Restart it');
  });

  it('opens on the design section from "Learn system design"', () => {
    mount();
    menu();
    press(button('Learn system design'));
    expect(scrolled.at(-1)).toBe(section('design'));
  });

  it('opens scrolled to the verification section from the menu item', () => {
    mount();
    menu();
    press(button('Learn verification'));
    expect(document.getElementById('learn-picker-title')).not.toBeNull();
    expect(scrolled.at(-1)).toBe(section('verify'));
  });

  it('keeps ?learn=<id> working for a verify question', () => {
    window.history.replaceState(null, '', '/?learn=fixture-prove');
    mount();
    expect(card()?.textContent).toContain('Break it');
  });
});

describe('the welcome card', { timeout: 30_000 }, () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('keeps one main button and adds one line that links the verification course', () => {
    mount();
    const here = document.querySelector('.start-here')!;
    expect(here.querySelectorAll('.btn-primary')).toHaveLength(1);
    const line = here.querySelector('.start-here-verify')!;
    expect(line.textContent).toBe('Or learn to catch the bugs tests miss');
    // The count it quotes is the design course's, not every question.
    expect(here.textContent).toContain(`${designCount} questions`);
    press(line.querySelector('button')!);
    expect(document.getElementById('learn-picker-title')).not.toBeNull();
    expect(scrolled.at(-1)).toBe(section('verify'));
  });
});

describe('Prove it', { timeout: 120_000 }, () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/?learn=fixture-prove');
  });

  it('runs the real search from the button, shows its progress, and ticks with the result', () => {
    mount();
    expect(next().disabled).toBe(true);
    press(button('Try to break it'));
    // The search is running: its progress is on the card, and the step has not ticked.
    expect(card()!.querySelector('[data-prove="running"]')).not.toBeNull();
    expect(card()!.querySelector('[role="progressbar"]')).not.toBeNull();
    expect(next().disabled).toBe(true);
    expect(why()).toBe('');
    runUntil(() => why() !== '', 60);
    // The same search, run to the end here: the line is what it measured.
    const design = designAt(PROVE_FIXTURE, 0);
    const r = runProve(design, PROVE_FIXTURE.steps[0]!.prove!);
    expect(r.status).toBe('broke');
    expect(why()).toBe(proveLine(r, namesOf(design)));
    expect(why()).toMatch(/^Broke it\. /);
    expect(card()!.querySelector('[data-prove="running"]')).toBeNull();
    expect(next().disabled).toBe(false);

    // Step two: keys at Payments, so it holds.
    press(next());
    press(button('Try again'));
    runUntil(() => why() !== '', 60);
    const held = runProve(designAt(PROVE_FIXTURE, 1), PROVE_FIXTURE.steps[1]!.prove!);
    expect(held.status).toBe('held');
    expect(why()).toBe(proveLine(held, namesOf(designAt(PROVE_FIXTURE, 1))));
    expect(why()).toMatch(/^Held across \d+ fault schedules\.$/);
  });

  it('stops the search when the step is started again, and runs it again on the button', () => {
    mount();
    press(button('Try to break it'));
    press(button('Start this step again'));
    expect(card()!.querySelector('[data-prove="running"]')).toBeNull();
    runUntil(() => false, 10);
    expect(why()).toBe('');
    press(button('Try to break it'));
    runUntil(() => why() !== '', 60);
    expect(why()).toMatch(/^Broke it\. /);
  });
});

describe('the Lost mark on the canvas', { timeout: 120_000 }, () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/?learn=fixture-lost');
  });

  it('appears on the store that lost saved writes, and clears when they age out', () => {
    mount();
    // The guess is not made yet, and nothing is lost: nothing drawn.
    expect(mark()).toBeNull();
    press(button('Open the shop'));
    runUntil(() => why() !== '', 20);
    expect(mark()).toBeNull();
    press(button('Restart Orders'));
    runUntil(() => said() !== '', 30);
    expect(said()).toMatch(/^Lost [1-9]\d*\.$/);
    expect(mark()).toMatch(/^Lost: [1-9]\d*$/);
    const at = document
      .querySelector('.cv-violation')
      ?.closest('[data-id]')
      ?.getAttribute('data-id');
    expect(at).toBe('orders');
    // Nothing else restarts, so the count falls to zero and the mark goes.
    runUntil(() => mark() === null, 40);
    expect(mark()).toBeNull();
  });

  it('goes with the lesson', () => {
    mount();
    press(button('Open the shop'));
    runUntil(() => why() !== '', 20);
    press(button('Restart Orders'));
    runUntil(() => mark() !== null, 30);
    expect(mark()).not.toBeNull();
    press(button('Leave lesson'));
    expect(mark()).toBeNull();
  });
});

describe('a lesson step on the learning path', { timeout: 30_000 }, () => {
  const lesson = les('fixture-prove', 'Break a checkout, then fix it.');
  beforeEach(() => {
    (LEARNING_PATH[0]!.steps as PathStep[]).unshift(lesson);
  });
  afterEach(() => {
    (LEARNING_PATH[0]!.steps as PathStep[]).shift();
  });

  it("shows as a Lesson with the question's name, and opens it from its button", () => {
    mount();
    menu();
    press(button('Learning path'));
    const dialog = document.querySelector<HTMLElement>('[aria-labelledby="lp-title"]')!;
    const row = [...dialog.querySelectorAll('.lp-step')].find((r) =>
      r.textContent?.includes('Fixture: prove it'),
    )!;
    expect(row.querySelector('.lp-kind')?.textContent).toBe('Lesson');
    expect(row.querySelector('.lp-step-learn')?.textContent).toBe(lesson.learn);
    expect(row.getAttribute('data-status')).toBe('todo');
    press(row.querySelector('button')!);
    expect(card()?.textContent).toContain('Break it');
  });

  it('counts as done once the lesson is finished', () => {
    localStorage.setItem(
      LEARN_KEY,
      JSON.stringify({ steps: {}, done: ['fixture-prove'], startDismissed: true }),
    );
    mount();
    menu();
    press(button('Learning path'));
    const dialog = document.querySelector<HTMLElement>('[aria-labelledby="lp-title"]')!;
    const row = [...dialog.querySelectorAll('.lp-step')].find((r) =>
      r.textContent?.includes('Fixture: prove it'),
    )!;
    expect(row.getAttribute('data-status')).toBe('done');
  });
});
