// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from '../App';
import { LEARN_KEY } from './interview/progress';
import { TOUR_KEY } from './tourSteps';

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
  it('opens straight from ?learn= with the first step on the canvas', () => {
    mount();
    expect(card()).not.toBeNull();
    expect(count()).toContain('Design a URL shortener');
    expect(count()).toContain('step 1 of 5');
    expect(title()).toBe('One server');
    expect(card()?.closest('[data-chrome]')).not.toBeNull();
    expect(nodeIds().sort()).toEqual(['api', 'client', 'db']);
    expect(card()?.querySelectorAll('.learn-strip-item')).toHaveLength(5);
  });

  it('ignores a question that does not exist', () => {
    window.history.replaceState(null, '', '/?learn=nope');
    mount();
    expect(card()).toBeNull();
  });

  it('asks first, does second, and says why only once the engine shows it', () => {
    mount();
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
    expect(why()).toBe('');
    expect(button('Next: More servers').disabled).toBe(true);
    runUntil(() => why() !== '', 40);
    expect(why()).toMatch(/^The database fills up first\. It is \d/);
    // Every number in it was read from the run, and the guess is judged.
    expect(card()?.querySelector('.learn-verdict')?.textContent).toContain(
      'Not this time',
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
    doStep();
    press(button('Next: More servers'));
    expect(count()).toContain('step 2 of 5');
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
    expect(count()).toContain('step 2 of 5');
    // The step is opened again from its start: the guess is gone.
    expect(why()).toBe('');
    expect(card()?.querySelector('[data-picked]')).toBeNull();
    expect(button('Back').disabled).toBe(false);
  });

  it('puts a fault on the part through the same path as the inspector, and says what happened', () => {
    mount();
    doStep();
    press(button('Next: More servers'));
    doStep();
    press(button('Next: A cache'));
    doStep();
    expect(maybeButton('What if the cache restarts?')).toBeDefined();
    press(button('What if the cache restarts?'));
    // The fault is real: Undo has an entry for it, as it does for the inspector's buttons.
    expect(button('Undo').disabled).toBe(false);
    expect(said()).toBe('');
    runUntil(() => said() !== '', 40);
    expect(said()).toMatch(/while it was down up to \d+(\.\d)?% of clicks failed/);
    expect(said()).not.toMatch(/n\/a/i);
    expect(maybeButton('What if the cache restarts?')).toBeUndefined();
  });

  it('remembers the step it reached, and picks up there after a reload', () => {
    mount();
    doStep();
    press(button('Next: More servers'));
    expect(JSON.parse(localStorage.getItem(LEARN_KEY) ?? '{}').steps).toEqual({
      'url-shortener': 1,
    });
    unmount();
    mount();
    expect(count()).toContain('step 2 of 5');
    expect(title()).toBe('More servers');
    // Opened on that step's own design, with the earlier steps' work in it.
    expect(nodeIds()).not.toContain('lb');
    expect(card()?.querySelector('.learn-choice')).not.toBeNull();
  });

  it('resumes on the last step when the student left before finishing', () => {
    localStorage.setItem(
      LEARN_KEY,
      JSON.stringify({
        steps: { 'url-shortener': 4 },
        done: [],
        startDismissed: false,
      }),
    );
    mount();
    expect(count()).toContain('step 5 of 5');
  });

  it('puts the card away on Undo, since the design it described is gone', () => {
    mount();
    doStep();
    press(button('Next: More servers'));
    expect(card()).not.toBeNull();
    press(button('Undo'));
    expect(card()).toBeNull();
  });

  it('finishes with the measured summary, and the next questions are not clickable', () => {
    mount();
    for (let i = 0; i < 4; i += 1) {
      doStep();
      press(card()!.querySelector<HTMLButtonElement>('.learn-next')!);
    }
    expect(count()).toContain('step 5 of 5');
    runUntil(() => why() !== '', 40);
    expect(why()).toMatch(/^Final numbers: the cache answers \d/);
    expect(why()).not.toMatch(/n\/a/i);
    const soon = [...card()!.querySelectorAll('.learn-more-item')];
    expect(soon.map((l) => l.textContent)).toEqual([
      'Design a rate limiterComing soon',
      'Design a chat appComing soon',
    ]);
    expect(
      card()?.querySelectorAll('.learn-more-item button, .learn-more-item a'),
    ).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem(LEARN_KEY) ?? '{}').done).toEqual([
      'url-shortener',
    ]);
    press(button('Finish'));
    expect(card()).toBeNull();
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
    expect(maybeButton('Start: Design a URL shortener')).toBeDefined();
  });

  it('starts the question, and the tour never shows after it', () => {
    mount();
    press(button('Start: Design a URL shortener'));
    expect(card()).not.toBeNull();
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
    expect(card()).not.toBeNull();
  });

  it('is on the learning path dialog too', () => {
    localStorage.setItem(TOUR_KEY, '1');
    mount();
    press(document.querySelector<HTMLElement>('[aria-haspopup="menu"]')!);
    press(button('Learning path'));
    press(button('Design a URL shortener'));
    expect(card()).not.toBeNull();
  });
});
