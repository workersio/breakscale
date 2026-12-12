import { useCallback, useEffect, useRef, useState, type TransitionEvent } from 'react';

import './presence.css';

/**
 * Exit presence for a panel that slides out before it unmounts.
 *
 * A conditionally rendered panel cannot animate its exit: the element is gone
 * from the DOM a frame before any transition could run. This hook keeps the
 * panel mounted through the exit. `mounted` is what the caller renders on;
 * `closing` is true only during the exit window, and is what the caller uses
 * to apply the exit animation class and to mark the panel `inert` so a
 * leaving panel is never focusable or readable mid-flight.
 *
 * The motion itself is a CSS TRANSITION between two states (open, and the
 * `.is-closing` end state), never a keyframe. A transition always starts from
 * the value the element has right now, so closing a panel that is still
 * opening turns it around where it is, and reopening one that is closing
 * does the same. Keyframes restart from their first frame, which is the jump
 * this replaced.
 *
 * Unmounting is driven by the caller reporting `transitionend` via `unmount`
 * (see `presenceEnd`), with a timeout as the safety net: if the exit
 * transition never fires (a display: none ancestor, a suspended tab), the
 * panel still leaves the DOM instead of lingering forever. The timeout is
 * deliberately longer than the longest motion token (200ms), so under normal
 * conditions `transitionend` always wins. It is cancelled the moment the
 * panel reopens, and `unmount` itself refuses while `open` is true, so a
 * stale event or timer can never remove a panel the reader just reopened.
 *
 * Costs nothing while idle: a closed panel is fully unmounted, and an open
 * one carries no timers and no listeners.
 */
export function usePresence(
  open: boolean,
  timeoutMs = 300,
): { mounted: boolean; closing: boolean; unmount: () => void } {
  const [mounted, setMounted] = useState(open);

  // Opening must mount synchronously, in this same render, so the entrance
  // animation's first frame is the first frame the panel exists. This is the
  // documented "adjust state during render" pattern; React re-renders
  // immediately without committing the intermediate state.
  if (open && !mounted) setMounted(true);

  const closing = mounted && !open;

  useEffect(() => {
    if (!closing) return;
    const t = window.setTimeout(() => setMounted(false), timeoutMs);
    return () => window.clearTimeout(t);
  }, [closing, timeoutMs]);

  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const unmount = useCallback(() => {
    if (!openRef.current) setMounted(false);
  }, []);

  return { mounted, closing, unmount };
}

/**
 * The `onTransitionEnd` handler for the element whose exit transition ends
 * the panel's life. Only the element's own transitions count: a transition
 * on a child (a hover, a chart) bubbles through here too.
 */
export function presenceEnd(
  closing: boolean,
  unmount: () => void,
): (e: TransitionEvent<HTMLElement>) => void {
  return (e) => {
    if (closing && e.target === e.currentTarget) unmount();
  };
}
