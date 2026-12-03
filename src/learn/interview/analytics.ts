import { track } from '@vercel/analytics';

/**
 * Count a student starting or finishing a question. Fire and forget: it can
 * neither throw nor wait, and outside a Vercel deployment it does nothing.
 */
export function trackLearn(
  event: 'learn_start' | 'learn_finish',
  question: string,
): void {
  try {
    if (typeof track === 'function') track(event, { question });
  } catch {
    // Blocked or missing: nobody is waiting on a count.
  }
}
