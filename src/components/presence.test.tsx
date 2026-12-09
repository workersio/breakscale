// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { presenceEnd, usePresence } from './presence';

/*
 * The state logic behind every dialog, sheet and menu that animates out.
 * jsdom runs no CSS transitions, so the transitionend the exit would fire is
 * delivered by hand, exactly as a browser delivers it.
 */

let container: HTMLDivElement;
let root: Root;
let last: ReturnType<typeof usePresence>;

function Probe({ open }: { open: boolean }) {
  last = usePresence(open);
  if (!last.mounted) return null;
  return (
    <div
      id="panel"
      className={last.closing ? 'is-closing' : ''}
      onTransitionEnd={presenceEnd(last.closing, last.unmount)}
    >
      <span id="child" />
    </div>
  );
}

const draw = (open: boolean) => act(() => root.render(<Probe open={open} />));
const panel = () => document.getElementById('panel');
const endOf = (el: Element | null) =>
  act(() => {
    el?.dispatchEvent(new Event('transitionend', { bubbles: true }));
  });
const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('usePresence', () => {
  it('keeps the panel mounted through the exit, then removes it on transitionend', () => {
    draw(true);
    draw(false);
    expect(panel()?.className).toBe('is-closing');
    endOf(panel());
    expect(panel()).toBeNull();
  });

  it('removes the panel after the timeout when no transition ever ends', () => {
    draw(true);
    draw(false);
    wait(299);
    expect(panel()).not.toBeNull();
    wait(2);
    expect(panel()).toBeNull();
  });

  it('can be reversed: reopening mid-exit keeps the same element', () => {
    draw(true);
    const el = panel();
    draw(false);
    draw(true);
    expect(panel()).toBe(el);
    expect(panel()?.className).toBe('');
  });

  it('cancels the exit timeout when the panel reopens', () => {
    draw(true);
    draw(false);
    wait(250);
    draw(true);
    wait(1000);
    expect(panel()).not.toBeNull();
    expect(panel()?.className).toBe('');
  });

  it('restarts the timeout for a second close', () => {
    draw(true);
    draw(false);
    wait(250);
    draw(true);
    draw(false);
    wait(250);
    // 500ms after the first close, but only 250 after the last: still there.
    expect(panel()).not.toBeNull();
    wait(100);
    expect(panel()).toBeNull();
  });

  it('ignores a stale transitionend once the panel reopened', () => {
    draw(true);
    draw(false);
    draw(true);
    endOf(panel());
    expect(panel()).not.toBeNull();
  });

  it('refuses to unmount while open, whoever asks', () => {
    draw(true);
    act(() => last.unmount());
    expect(panel()).not.toBeNull();
  });

  it('ignores the transitions of a child', () => {
    draw(true);
    draw(false);
    endOf(document.getElementById('child'));
    expect(panel()).not.toBeNull();
    endOf(panel());
    expect(panel()).toBeNull();
  });

  it('ends in the state of the last of five fast toggles', () => {
    for (const open of [true, false, true, false, true]) {
      draw(open);
      wait(60);
    }
    expect(panel()).not.toBeNull();
    expect(panel()?.className).toBe('');
    wait(1000);
    expect(panel()).not.toBeNull();

    for (const open of [false, true, false]) {
      draw(open);
      wait(60);
    }
    expect(panel()?.className).toBe('is-closing');
    endOf(panel());
    expect(panel()).toBeNull();
  });
});
