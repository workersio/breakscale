// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from '../App';
import { LEARN_KEY } from './interview/progress';
import { QUESTIONS, questionsIn } from './interview/questions';

/** The design course: what the welcome card and the first picker section count. */
const DESIGN = questionsIn('design');
import { CHEERS, cheerFor } from './interview/session';
import { readFileSync } from 'node:fs';
import { TOUR_KEY } from './tourSteps';
import { PHONE_QUERY } from '../phoneQuery';

/**
 * The guided interview question in the whole app, on the running engine,
 * pressed with real pointer sequences. Every tick comes from the simulation
 * advancing, never from the test setting a step.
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

function mount(): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<App />));
}

function unmount(): void {
  act(() => root.unmount());
  container.remove();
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
  const el = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
  );
  if (!el) throw new Error(`no button ${name}`);
  return el;
}

const maybeButton = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === name,
  );

const card = () => document.querySelector<HTMLElement>('.learn-card');
const count = () => card()?.querySelector('.task-count')?.textContent ?? '';
const title = () => document.getElementById('learn-title')?.textContent ?? '';
const why = () =>
  card()?.querySelector('.learn-why:not(.learn-said)')?.textContent ?? '';
const said = () => card()?.querySelector('.learn-said')?.textContent ?? '';
const nodeIds = () =>
  [...document.querySelectorAll('[data-hit="node"]')].map((n) =>
    n.getAttribute('data-id'),
  );

function runUntil(done: () => boolean, seconds: number): void {
  for (let i = 0; i < seconds * 10 && !done(); i += 1) {
    act(() => {
      vi.advanceTimersByTime(100);
    });
  }
}

/** Leave the question's own screen for step one. */
function begin(): void {
  press(button('Start building'));
}

/** Open the question, leave its screen, and finish the first `n` steps. */
function finishSteps(n: number): void {
  begin();
  for (let i = 0; i < n; i += 1) {
    doStep();
    press(card()!.querySelector<HTMLButtonElement>('.learn-next')!);
  }
}

/** Guess the right answer, press the step's button, and watch until it ticks. */
function doStep(): void {
  const answer = card()?.querySelectorAll<HTMLButtonElement>('.learn-choice');
  if (answer && answer.length > 0) press(answer[0]!);
  press(card()!.querySelector<HTMLButtonElement>('.card-float-actions .btn-primary')!);
  runUntil(() => why() !== '', 40);
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  vi.useFakeTimers();
  vi.stubGlobal('PointerEvent', FakePointerEvent);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('offline'))),
  );
  localStorage.clear();
  // Not a first visit, so "Start here" and the tour stay out of the way.
  localStorage.setItem(TOUR_KEY, '1');
  window.history.replaceState(null, '', '/?learn=url-shortener');
});

afterEach(() => {
  if (container?.isConnected) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// Each case mounts the whole App and runs the engine for simulated seconds,
// which a loaded runner can stretch past the default 5s.
describe('the interview question', { timeout: 60_000 }, () => {
  it('opens straight from ?learn= on the question, with the first design on the canvas', () => {
    mount();
    expect(card()).not.toBeNull();
    expect(count()).toContain('Design a URL shortener');
    expect(title()).toBe('The question');
    expect(card()?.closest('[data-chrome]')).not.toBeNull();
    expect(nodeIds().sort()).toEqual(['api', 'client', 'db']);
    // The sources' figures are labelled as their assumptions, each with a link.
    const text = card()?.textContent ?? '';
    expect(text).toContain('ByteByteGo assumes');
    expect(text).toContain('Hello Interview assumes');
    expect(text).toContain('86,400');
    expect(text).toContain('not measurements');
    expect(card()?.querySelector('.learn-strip')).toBeNull();
    for (const a of card()!.querySelectorAll('a')) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
      expect(a.getAttribute('href')).toMatch(/^https:\/\//);
    }
    expect(card()!.querySelectorAll('a').length).toBeGreaterThanOrEqual(4);
  });

  const findButton = () => document.querySelector('.fp-trigger');

  it('keeps "Find the problem" on a desktop while the card is open', () => {
    mount();
    expect(card()).not.toBeNull();
    expect(findButton()).not.toBeNull();
  });

  it('hides "Find the problem" under the card on a phone, and brings it back after', () => {
    vi.stubGlobal(
      'matchMedia',
      (query: string) =>
        ({
          matches: query === PHONE_QUERY,
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
        }) as unknown as MediaQueryList,
    );
    mount();
    expect(card()).not.toBeNull();
    expect(findButton()).toBeNull();
    press(button('Leave lesson'));
    expect(card()).toBeNull();
    expect(findButton()).not.toBeNull();
  });

  it('goes to the first step from "Start building"', () => {
    mount();
    begin();
    expect(count()).toContain('step 1 of 7');
    expect(title()).toBe('One server');
    expect(card()?.querySelectorAll('.learn-strip-item')).toHaveLength(7);
    expect(nodeIds().sort()).toEqual(['api', 'client', 'db']);
  });

  it('ignores a question that does not exist', () => {
    window.history.replaceState(null, '', '/?learn=nope');
    mount();
    expect(card()).toBeNull();
  });

  it('asks first, does second, and says why only once the engine shows it', () => {
    mount();
    begin();
    // The button waits for a guess, and the answer is not given away.
    const go = button('Send 1,000 clicks a second');
    expect(go.disabled).toBe(true);
    expect(why()).toBe('');
    expect(card()?.querySelector('[data-answer]')).toBeNull();
    press(button('Neither, it copes fine'));
    expect(go.disabled).toBe(false);
    press(go);
    // Watching: the live figures show, the sentence does not.
    expect(card()?.querySelector('.task-figs')).not.toBeNull();
    expect(card()?.querySelector('.learn-live .learn-watching')).not.toBeNull();
    expect(why()).toBe('');
    expect(button('Next: More servers').disabled).toBe(true);
    runUntil(() => why() !== '', 40);
    expect(card()?.querySelector('.learn-watching')).toBeNull();
    expect(button('Neither, it copes fine').disabled).toBe(true);
    expect(button('The database (the answer)').disabled).toBe(true);
    expect(why()).toMatch(/^The database fills up first\. It is \d/);
    // Every number in it was read from the run, and the guess is judged.
    expect(card()?.querySelector('.learn-verdict')?.textContent).toContain(
      'Not quite.',
    );
    expect(card()?.querySelector('[data-answer="right"]')?.textContent).toContain(
      'The database',
    );
    expect(why()).not.toMatch(/n\/a/i);
    expect(card()?.querySelector('.learn-live')?.getAttribute('aria-live')).toBe(
      'polite',
    );
  });

  it('grows the design one step at a time, and Back returns to the one before', () => {
    mount();
    begin();
    doStep();
    press(button('Next: More servers'));
    expect(count()).toContain('step 2 of 7');
    // The piece is added by the button, not before it.
    expect(nodeIds()).not.toContain('lb');
    doStep();
    expect(nodeIds()).toContain('lb');
    expect(why()).toMatch(/clicks a second reach the database/);
    press(button('Next: A cache'));
    expect(nodeIds()).toContain('lb');
    expect(nodeIds()).not.toContain('cache');
    doStep();
    expect(why()).toMatch(
      /^The cache answers \d+(\.\d)?% of clicks, so the database only sees/,
    );
    expect(nodeIds()).toContain('cache');
    press(button('Back'));
    expect(count()).toContain('step 2 of 7');
    // The step is opened again from its start: the guess is gone.
    expect(why()).toBe('');
    expect(card()?.querySelector('[data-picked]')).toBeNull();
    expect(button('Back').disabled).toBe(false);
  });

  it('puts a fault on the part through the same path as the inspector, and says what happened', () => {
    mount();
    begin();
    doStep();
    press(button('Next: More servers'));
    doStep();
    press(button('Next: A cache'));
    doStep();
    expect(maybeButton('Restart the cache')).toBeDefined();
    press(button('Restart the cache'));
    // The fault is real: Undo has an entry for it, as it does for the inspector's buttons.
    expect(button('Undo').disabled).toBe(false);
    expect(said()).toBe('');
    runUntil(() => said() !== '', 40);
    expect(said()).toMatch(/at worst \d+(\.\d)?% of clicks failed while it was down/);
    expect(said()).not.toMatch(/n\/a/i);
    expect(maybeButton('Restart the cache')).toBeUndefined();
  });

  it('remembers the step it reached, and picks up there after a reload', () => {
    mount();
    begin();
    doStep();
    press(button('Next: More servers'));
    expect(JSON.parse(localStorage.getItem(LEARN_KEY) ?? '{}').steps).toEqual({
      'url-shortener': 1,
    });
    unmount();
    mount();
    expect(count()).toContain('step 2 of 7');
    expect(title()).toBe('More servers');
    // Opened on that step's own design, with the earlier steps' work in it.
    expect(nodeIds()).not.toContain('lb');
    expect(card()?.querySelector('.learn-choice')).not.toBeNull();
  });

  it('resumes on the last step when the student left before finishing', () => {
    localStorage.setItem(
      LEARN_KEY,
      JSON.stringify({
        steps: { 'url-shortener': 6 },
        done: [],
        startDismissed: false,
      }),
    );
    mount();
    expect(count()).toContain('step 7 of 7');
  });

  it('puts the card away on Undo, since the design it described is gone', () => {
    mount();
    begin();
    doStep();
    press(button('Next: More servers'));
    expect(card()).not.toBeNull();
    press(button('Undo'));
    expect(card()).toBeNull();
  });

  it('keeps the interviewer line behind an "Interview tip" chip, shown after the why', () => {
    mount();
    begin();
    const tip = () => card()?.querySelector<HTMLDetailsElement>('.learn-disclosure');
    expect(tip()).toBeNull();
    doStep();
    expect(tip()?.querySelector('summary')?.textContent).toBe('Interview tip');
    expect(tip()?.open).toBe(false);
    press(tip()!.querySelector('summary')!);
    const text = card()?.querySelector('.learn-interviewers')?.textContent ?? '';
    expect(text).toMatch(/^What read to write ratio/);
    expect(text).toMatch(/Pick one and say why/);
  });

  it('walks every step on the running engine and finishes with the wrap-up', () => {
    mount();
    begin();
    const said: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      doStep();
      said.push(why());
      press(card()!.querySelector<HTMLButtonElement>('.learn-next')!);
    }
    expect(said[3]).toMatch(
      /^The 3 copies shared the \d+ requests a second the cache missed/,
    );
    expect(said[4]).toMatch(
      /^At the peak, [\d,]+ clicks a second came and the cache answered/,
    );
    expect(said[5]).toMatch(
      /^Creators asked for \d+ new links a second\. The limiter let/,
    );
    for (const t of said) expect(t).not.toMatch(/n\/a/i);
    expect(count()).toContain('step 7 of 7');
    // The click-counting queue step is gone.
    expect(nodeIds()).not.toContain('queue');
    runUntil(() => why() !== '', 40);
    expect(why()).toMatch(/^Final numbers: the cache answers \d/);
    expect(why()).not.toMatch(/n\/a/i);
    const folds = [...card()!.querySelectorAll('.learn-disclosure-summary')].map(
      (h) => h.textContent,
    );
    expect(folds).toContain("What the simulator can't show");
    expect(folds).toContain('Further reading');
    const cannot = card()!.textContent ?? '';
    for (const word of [
      'base62',
      '301',
      'Which kind of database',
      'Counting clicks',
      'Bloom filters',
    ]) {
      expect(cannot).toContain(word);
    }
    const links = [...card()!.querySelectorAll('a')];
    // Six limits and five readings, each with a link out.
    expect(links.length).toBe(11);
    for (const a of links) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    }
    // The next question in course order is offered, with the whole list.
    expect(maybeButton('Next: Design a rate limiter')).toBeDefined();
    expect(maybeButton('All questions')).toBeDefined();
    // Reaching the wrap-up does not count: only Finish does.
    expect(JSON.parse(localStorage.getItem(LEARN_KEY) ?? '{}').done ?? []).toEqual([]);
    press(button('Finish'));
    expect(card()).toBeNull();
    expect(JSON.parse(localStorage.getItem(LEARN_KEY) ?? '{}').done).toEqual([
      'url-shortener',
    ]);
  });

  it('changes a setting in place for a what-if on the rate limiter', () => {
    mount();
    finishSteps(5);
    expect(title()).toBe('Limit creates');
    doStep();
    expect(nodeIds()).toContain('limiter');
    press(button('Remove the limit'));
    expect(said()).toBe('');
    runUntil(() => said() !== '', 40);
    expect(said()).toMatch(/^With no limit, \d+ creates a second hit the write path/);
    expect(said()).not.toMatch(/n\/a/i);
  });

  it('puts the card away on Leave and keeps the design', () => {
    mount();
    press(button('Leave lesson'));
    expect(card()).toBeNull();
    expect(nodeIds()).toContain('db');
  });
});

describe('the way in', { timeout: 30_000 }, () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('says "New to system design? Start here" to a first-time visitor, before the tour', () => {
    mount();
    expect(document.getElementById('start-here-title')?.textContent).toBe(
      'New to system design? Start here',
    );
    expect(document.querySelector('.tour-card')).toBeNull();
    expect(maybeButton('Start: Scale from zero to millions of users')).toBeDefined();
    expect(document.querySelector('.start-here')?.textContent).toContain(
      `${DESIGN.length} questions`,
    );
  });

  it('starts the question, and the tour never shows after it', () => {
    mount();
    press(button('Start: Scale from zero to millions of users'));
    expect(card()).not.toBeNull();
    expect(count()).toContain('Scale from zero to millions of users');
    expect(document.getElementById('start-here-title')).toBeNull();
    expect(document.querySelector('.tour-card')).toBeNull();
    expect(localStorage.getItem(TOUR_KEY)).toBe('1');
  });

  it('carries on to the quick tour when asked, and does not ask again', () => {
    mount();
    press(button('Take the quick tour'));
    expect(document.querySelector('.tour-card')).not.toBeNull();
    expect(JSON.parse(localStorage.getItem(LEARN_KEY) ?? '{}').startDismissed).toBe(
      true,
    );
    unmount();
    localStorage.removeItem(TOUR_KEY);
    mount();
    expect(document.getElementById('start-here-title')).toBeNull();
  });

  it('stays out of the way of a returning visitor, who has the menu and the path', () => {
    localStorage.setItem(TOUR_KEY, '1');
    mount();
    expect(document.getElementById('start-here-title')).toBeNull();
    press(document.querySelector<HTMLElement>('[aria-haspopup="menu"]')!);
    press(button('Learn system design'));
    // The menu opens the list, and nothing starts until one is picked.
    expect(card()).toBeNull();
    press(button('Start question 1, Scale from zero to millions of users'));
    expect(card()).not.toBeNull();
  });

  it('is on the learning path dialog too', () => {
    localStorage.setItem(TOUR_KEY, '1');
    mount();
    press(document.querySelector<HTMLElement>('[aria-haspopup="menu"]')!);
    press(button('Learning path'));
    press(button('Learn system design'));
    expect(document.getElementById('learn-picker-title')).not.toBeNull();
    press(button('Start question 2, Design a URL shortener'));
    expect(card()).not.toBeNull();
    expect(count()).toContain('Design a URL shortener');
  });

  it("lists every question in order with its steps and the student's progress", () => {
    localStorage.setItem(TOUR_KEY, '1');
    localStorage.setItem(
      LEARN_KEY,
      JSON.stringify({
        steps: { 'url-shortener': 2, 'scale-from-zero': 6 },
        done: ['scale-from-zero'],
        startDismissed: true,
      }),
    );
    mount();
    press(document.querySelector<HTMLElement>('[aria-haspopup="menu"]')!);
    press(button('Learn system design'));
    const dialog = document
      .getElementById('learn-picker-title')!
      .closest('[role="dialog"]')!;
    expect(dialog.textContent).toContain('basics to harder ideas');
    expect(dialog.textContent).toContain(`1 of ${DESIGN.length} done`);
    const rows = [
      ...dialog.querySelectorAll('.lp-course[data-course="design"] .lp-step'),
    ];
    expect(rows).toHaveLength(DESIGN.length);
    expect(rows.map((r) => r.querySelector('.lp-step-title')?.textContent)).toEqual(
      DESIGN.map((q) => q.name),
    );
    const badge = (i: number) => rows[i]!.querySelector('.lp-badge')?.textContent;
    expect(badge(0)).toBe('Done');
    expect(badge(1)).toBe(`Step 3 of ${DESIGN[1]!.steps.length}`);
    expect(badge(2)).toBe('Not started');
    for (const [i, q] of DESIGN.entries()) {
      expect(rows[i]!.querySelector('.lp-kind')?.textContent).toBe(
        `${q.steps.length} steps`,
      );
      expect(rows[i]!.textContent).toContain(q.blurb);
    }
  });

  it('opens the list from "See all 8 questions" on the welcome card', () => {
    mount();
    press(button(`See all ${DESIGN.length} questions`));
    expect(document.getElementById('learn-picker-title')).not.toBeNull();
    press(button('Start question 5, Design a news feed'));
    expect(count()).toContain('Design a news feed');
  });

  it('opens any question straight from ?learn=', () => {
    localStorage.setItem(TOUR_KEY, '1');
    window.history.replaceState(null, '', '/?learn=payment-system');
    mount();
    expect(count()).toContain('Design a payment system');
  });
});

describe('details behind a tap, and the feel of a guess', { timeout: 60_000 }, () => {
  const folded = () => [
    ...(card()?.querySelectorAll<HTMLDetailsElement>('details') ?? []),
  ];
  const url = QUESTIONS.find((q) => q.id === 'url-shortener')!;

  it('shows what it must do, one big line, and sizes behind "Sources and sizes"', () => {
    mount();
    const [sources] = folded();
    expect(sources?.querySelector('summary')?.textContent).toBe('Sources and sizes');
    expect(sources?.open).toBe(false);
    expect(
      card()?.querySelector('.learn-headline')?.textContent?.length,
    ).toBeGreaterThan(0);
    // The quotes live inside the fold, not beside the headline.
    expect(sources?.textContent).toContain('ByteByteGo assumes');
    expect(card()?.querySelector('.learn-headline')?.closest('details')).toBeNull();
    press(sources!.querySelector('summary')!);
    expect(sources?.open).toBe(true);
  });

  it('can be opened from the keyboard, since the summary is a native control', () => {
    mount();
    const summary = folded()[0]!.querySelector('summary')!;
    expect(summary.tagName).toBe('SUMMARY');
    expect(summary.closest('details')?.tagName).toBe('DETAILS');
    expect(summary.getAttribute('tabindex')).not.toBe('-1');
  });

  it('keeps the guess score in the header and saves it with the progress', () => {
    mount();
    begin();
    expect(card()?.querySelector('.learn-score')).toBeNull();
    doStep(); // the first choice is wrong on step 1
    expect(card()?.querySelector('.learn-score')?.textContent).toBe('0/1 first try');
    press(button('Next: More servers'));
    // Step 2: pick the right one.
    const right = url.steps[1]!.predict!.answer;
    press(card()!.querySelectorAll<HTMLButtonElement>('.learn-choice')[right]!);
    press(
      card()!.querySelector<HTMLButtonElement>('.card-float-actions .btn-primary')!,
    );
    runUntil(() => why() !== '', 40);
    expect(card()?.querySelector('.learn-score')?.textContent).toBe('1/2 first try');
    expect(JSON.parse(localStorage.getItem(LEARN_KEY) ?? '{}').guesses).toEqual({
      'url-shortener': { 0: false, 1: true },
    });
  });

  it('cheers a right guess with a pop, and says "Not quite" to a wrong one', () => {
    mount();
    begin();
    doStep();
    const wrong = card()!.querySelector('.learn-verdict')!;
    expect(wrong.textContent).toMatch(/^Not quite\./);
    expect(wrong.getAttribute('data-right')).toBe('false');
    expect(card()!.querySelector('[data-pop]')).toBeNull();
    expect(card()!.querySelector('[data-answer="right"]')).not.toBeNull();
    press(button('Next: More servers'));
    const right = url.steps[1]!.predict!.answer;
    press(card()!.querySelectorAll<HTMLButtonElement>('.learn-choice')[right]!);
    press(
      card()!.querySelector<HTMLButtonElement>('.card-float-actions .btn-primary')!,
    );
    runUntil(() => why() !== '', 40);
    expect(card()!.querySelector('.learn-verdict')!.textContent).toMatch(
      new RegExp(`^${cheerFor(1)}\\.`),
    );
    expect(card()!.querySelector('[data-pop]')?.textContent).toContain(
      url.steps[1]!.predict!.choices[right]!,
    );
  });

  it('picks cheers from a fixed list by step, never at random', () => {
    expect(CHEERS.length).toBeGreaterThanOrEqual(3);
    expect(cheerFor(0)).toBe(cheerFor(0));
    expect(new Set([0, 1, 2].map(cheerFor)).size).toBe(3);
    expect(cheerFor(CHEERS.length)).toBe(cheerFor(0));
  });

  it('labels a broken moment "You broke it" with the failing figure', () => {
    mount();
    finishSteps(2);
    doStep();
    press(button('Restart the cache'));
    expect(card()?.querySelector('.learn-broke-tag')?.textContent).toBe('You broke it');
    expect(card()?.querySelector('.learn-broke-fig')?.textContent).toMatch(/\d/);
    runUntil(() => said() !== '', 40);
    expect(card()?.querySelector('.learn-broke-tag')?.textContent).toBe('You broke it');
  });

  it('rings the part a step is about while it is watched and after its why', () => {
    mount();
    finishSteps(2);
    expect(document.querySelector('.cv-spotlight')).toBeNull();
    press(card()!.querySelectorAll<HTMLButtonElement>('.learn-choice')[0]!);
    press(
      card()!.querySelector<HTMLButtonElement>('.card-float-actions .btn-primary')!,
    );
    expect(document.querySelector('.cv-spotlight')).not.toBeNull();
    runUntil(() => why() !== '', 40);
    expect(document.querySelector('.cv-spotlight')).not.toBeNull();
  });

  it('celebrates the finish with the score and a big "Next" button', () => {
    mount();
    finishSteps(6);
    expect(card()?.querySelector('.learn-burst')).toBeNull();
    runUntil(() => why() !== '', 40);
    expect(card()?.querySelector('.learn-burst')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    expect(card()?.querySelector('.learn-done')?.textContent).toMatch(
      /You built it\. \d of \d right on the first try/,
    );
    const next = button('Next: Design a rate limiter');
    expect(next.className).toContain('btn-primary');
    expect(next.className).not.toContain('btn-sm');
    // The numbers come first, the two folds after.
    const order = [...card()!.querySelectorAll('.learn-why, .learn-done, details')].map(
      (e) => e.className || e.tagName,
    );
    expect(order[0]).toContain('learn-why');
    expect(folded().map((d) => d.querySelector('summary')?.textContent)).toEqual([
      "What the simulator can't show",
      'Further reading',
    ]);
    expect(folded().every((d) => !d.open)).toBe(true);
    // Going on counts this one as done and opens the next.
    press(next);
    expect(JSON.parse(localStorage.getItem(LEARN_KEY) ?? '{}').done).toEqual([
      'url-shortener',
    ]);
    expect(count()).toContain('Design a rate limiter');
  });

  it('turns every animation off under prefers-reduced-motion', () => {
    const css = readFileSync('src/learn/interview/LearnCard.css', 'utf8');
    const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(block).toMatch(/\.learn-choice\[data-pop\][\s\S]*animation: none/);
    expect(block).toMatch(/\.learn-burst[\s\S]*animation: none/);
    expect(block).toMatch(/\.learn-burst i \{\s*display: none/);
    expect(block).toMatch(/\.learn-watching::before[\s\S]*animation: none/);
    // Every keyframe animation in the file is covered by that block.
    for (const m of css.matchAll(/animation: ([\w-]+)/g)) {
      if (m[1] === 'none') continue;
      expect(['learn-pulse', 'learn-pop', 'learn-check', 'learn-dot']).toContain(m[1]);
    }
  });
});

describe('double charges on the canvas', { timeout: 60_000 }, () => {
  const mark = () =>
    document.querySelector<SVGTextElement>('.cv-violation-text')?.textContent ?? null;
  /** The part the mark sits on: the node group that holds it. */
  const markedPart = () =>
    document
      .querySelector('.cv-violation')
      ?.closest('[data-id]')
      ?.getAttribute('data-id') ?? null;

  beforeEach(() => {
    window.history.replaceState(null, '', '/?learn=payment-system');
  });

  it('marks the provider "Charged twice" once retries cause some, and clears it when keys stop them', () => {
    mount();
    finishSteps(2);
    // Step 3 measures them, but none are counted before the retries.
    expect(mark()).toBeNull();
    doStep();
    expect(why()).toMatch(/charged twice/);
    expect(mark()).toMatch(/^Charged twice: [1-9]\d*$/);
    expect(markedPart()).toBe('psp');
    // Step 4 keeps it on the same part until the keys are on and the count is gone.
    press(card()!.querySelector<HTMLButtonElement>('.learn-next')!);
    doStep();
    expect(why()).toMatch(/^0 charged twice/);
    expect(mark()).toBeNull();
  });

  it('takes the mark away when the lesson is left', () => {
    mount();
    finishSteps(2);
    doStep();
    expect(mark()).not.toBeNull();
    press(button('Leave lesson'));
    expect(card()).toBeNull();
    expect(mark()).toBeNull();
  });

  it('shows none on a step that does not measure them', () => {
    mount();
    finishSteps(1);
    doStep();
    expect(mark()).toBeNull();
  });
});
