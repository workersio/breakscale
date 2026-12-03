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
  /** Guesses made in each question: step index to whether the last guess was right. */
  readonly guesses: Readonly<Record<string, Readonly<Record<string, boolean>>>>;
}

const EMPTY: Stored = { steps: {}, done: [], startDismissed: false, guesses: {} };

function read(): Stored {
  try {
    const raw = localStorage.getItem(LEARN_KEY);
    if (!raw) return EMPTY;
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return EMPTY;
    const o = v as {
      steps?: unknown;
      done?: unknown;
      startDismissed?: unknown;
      guesses?: unknown;
    };
    const steps: Record<string, number> = {};
    if (typeof o.steps === 'object' && o.steps !== null) {
      for (const [k, n] of Object.entries(o.steps)) {
        if (typeof n === 'number' && Number.isInteger(n) && n >= 0) steps[k] = n;
      }
    }
    const done = Array.isArray(o.done)
      ? o.done.filter((x): x is string => typeof x === 'string')
      : [];
    const guesses: Record<string, Record<string, boolean>> = {};
    if (typeof o.guesses === 'object' && o.guesses !== null) {
      for (const [q, byStep] of Object.entries(o.guesses)) {
        if (typeof byStep !== 'object' || byStep === null) continue;
        const one: Record<string, boolean> = {};
        for (const [i, r] of Object.entries(byStep)) {
          if (typeof r === 'boolean') one[i] = r;
        }
        guesses[q] = one;
      }
    }
    return { steps, done, startDismissed: o.startDismissed === true, guesses };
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

/** The guesses kept for a question: step index to whether it was right. */
export function guessesOf(question: string): Readonly<Record<number, boolean>> {
  const out: Record<number, boolean> = {};
  for (const [i, r] of Object.entries(read().guesses[question] ?? {}))
    out[Number(i)] = r;
  return out;
}

/** Keep a question's guesses, replacing what was kept. */
export function rememberGuesses(
  question: string,
  guesses: Readonly<Record<number, boolean>>,
): void {
  const cur = read();
  const next: Record<string, boolean> = {};
  for (const [i, r] of Object.entries(guesses)) next[i] = r;
  if (JSON.stringify(cur.guesses[question] ?? {}) === JSON.stringify(next)) return;
  write({ ...cur, guesses: { ...cur.guesses, [question]: next } });
}

export function clearGuesses(question: string): void {
  const cur = read();
  if (cur.guesses[question] === undefined) return;
  const { [question]: _gone, ...rest } = cur.guesses;
  write({ ...cur, guesses: rest });
}

/** "3 of 4": right and made, from a question's guesses. */
export function scoreOf(guesses: Readonly<Record<number, boolean>>): {
  readonly right: number;
  readonly made: number;
} {
  const all = Object.values(guesses);
  return { right: all.filter(Boolean).length, made: all.length };
}
