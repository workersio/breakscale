/* ------------------------------------------------------------------ *
 * What the student has done in the interview questions, kept in
 * localStorage as pathProgress.ts keeps the path. Every access is wrapped:
 * corrupt or blocked storage reads as "nothing done", never as a failed boot.
 * ------------------------------------------------------------------ */

export const LEARN_KEY = 'breakscale.learn.v1';

interface Stored {
  /** The furthest step reached in each question, 0-based. */
  readonly steps: Readonly<Record<string, number>>;
  /** Questions finished. */
  readonly done: readonly string[];
  /** "Start here" was answered with "no thanks", so it stays out of the way. */
  readonly startDismissed: boolean;
}

const EMPTY: Stored = { steps: {}, done: [], startDismissed: false };

function read(): Stored {
  try {
    const raw = localStorage.getItem(LEARN_KEY);
    if (!raw) return EMPTY;
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return EMPTY;
    const o = v as { steps?: unknown; done?: unknown; startDismissed?: unknown };
    const steps: Record<string, number> = {};
    if (typeof o.steps === 'object' && o.steps !== null) {
      for (const [k, n] of Object.entries(o.steps)) {
        if (typeof n === 'number' && Number.isInteger(n) && n >= 0) steps[k] = n;
      }
    }
    const done = Array.isArray(o.done)
      ? o.done.filter((x): x is string => typeof x === 'string')
      : [];
    return { steps, done, startDismissed: o.startDismissed === true };
  } catch {
    return EMPTY;
  }
}

function write(next: Stored): void {
  try {
    localStorage.setItem(LEARN_KEY, JSON.stringify(next));
  } catch {
    // Blocked or full: progress lasts this visit only.
  }
}

/** The furthest step reached in a question, or 0. */
export function reachedStep(question: string): number {
  return read().steps[question] ?? 0;
}

/** Remember how far a question has got. Never moves backwards. */
export function rememberStep(question: string, step: number): void {
  const cur = read();
  if ((cur.steps[question] ?? -1) >= step) return;
  write({ ...cur, steps: { ...cur.steps, [question]: step } });
}

export function isFinished(question: string): boolean {
  return read().done.includes(question);
}

export function rememberFinished(question: string): void {
  const cur = read();
  if (cur.done.includes(question)) return;
  write({ ...cur, done: [...cur.done, question] });
}

/** Has the student started this question, even a step in? */
export function hasStarted(question: string): boolean {
  const cur = read();
  return cur.steps[question] !== undefined || cur.done.includes(question);
}

export function startDismissed(): boolean {
  return read().startDismissed;
}

export function dismissStart(): void {
  const cur = read();
  if (!cur.startDismissed) write({ ...cur, startDismissed: true });
}
