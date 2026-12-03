import { useEffect, useRef, type RefObject } from 'react';

/**
 * Reports an element's height to the shell as it changes, and null when it
 * goes away. The shell keeps the diagram's frame above the card with it.
 */
export function useSheetHeight(
  ref: RefObject<HTMLElement | null>,
  onResize: ((height: number | null) => void) | undefined,
  /** Changes when the ref's element is swapped for another. */
  swap?: unknown,
): void {
  const cb = useRef(onResize);
  useEffect(() => {
    cb.current = onResize;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      cb.current?.(el.getBoundingClientRect().height);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      cb.current?.(null);
    };
  }, [ref, swap]);
}
