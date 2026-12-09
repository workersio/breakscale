// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from '../App';
import { TOUR_KEY } from './tourSteps';

/**
 * "See it break" in the glossary, in the whole app: the button closes the
 * glossary and opens the lesson on the step that shows the idea.
 */

class FakePointerEvent extends MouseEvent {
  pointerId = 1;
  pointerType = 'mouse';
  isPrimary = true;
}

let container: HTMLDivElement;
let root: Root;

function press(el: Element): void {
  const at = { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 5 };
  act(() => {
    el.dispatchEvent(new FakePointerEvent('pointerdown', { ...at, buttons: 1 }));
    el.dispatchEvent(new MouseEvent('mousedown', { ...at, buttons: 1 }));
  });
  act(() => {
    el.dispatchEvent(new FakePointerEvent('pointerup', { ...at, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('mouseup', { ...at, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('click', { ...at, buttons: 0, detail: 1 }));
  });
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
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  localStorage.setItem(TOUR_KEY, '1');
  window.history.replaceState(null, '', '/');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<App />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('glossary: See it break', { timeout: 60_000 }, () => {
  it('opens the lesson on the step that shows the idea', () => {
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }));
    });
    const input = document.querySelector<HTMLInputElement>('.gl-search-input');
    expect(input).not.toBeNull();
    act(() => {
      const set = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set;
      set?.call(input, 'double booking');
      input?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const entry = document.querySelector('[data-entry="double-booking"]');
    expect(entry).not.toBeNull();
    const seeIt = entry?.querySelector<HTMLButtonElement>('.gl-seeit');
    expect(seeIt?.textContent).toBe('See it break');
    press(seeIt!);
    act(() => {
      vi.advanceTimersByTime(500);
    });

    const card = document.querySelector('.learn-card');
    expect(card).not.toBeNull();
    expect(card?.querySelector('.task-count')?.textContent).toContain('step 3 of 7');
    expect(document.getElementById('learn-title')?.textContent).toBe('Try again');
    // The glossary is gone, and no intro screen stands in the way.
    expect(document.querySelector('.gl-sheet')).toBeNull();
    expect(card?.querySelector('.learn-choice')).not.toBeNull();
  });
});
