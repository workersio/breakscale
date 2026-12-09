import { scheduleSentence } from '../../components/breakCopy';
import type { Names } from '../../components/breakCopy';
import { DEFAULT_OPTIONS, searchDesign } from '../../sim/breakit';
import type { BreakOptions, SearchResult } from '../../sim/breakit';
import type { Topology } from '../../sim/types';
import { searchSteps } from '../../sim/verify';
import type { Prove } from './types';

/* ------------------------------------------------------------------ *
 * "Prove it": the Can you break it? search, run from a lesson step.
 *
 * The search is the one the Break it panel runs (breakit.ts, in the same
 * worker). A lesson only changes how much of it is run, and how the answer
 * is said: one line, with the figures read from the result.
 * ------------------------------------------------------------------ */

/**
 * Fault schedules a lesson tries before it says "held". The panel's 500 take
 * about 7 s on a design that holds; 150 take about 1.8 s (measured on the
 * checkout design, one machine, bun) and still cover every single fault
 * and many pairs. The result line says how many were tried.
 */
export const LESSON_BUDGET = 150;

export const LESSON_PROVE_OPTIONS: BreakOptions = {
  ...DEFAULT_OPTIONS,
  budget: LESSON_BUDGET,
};

/** The options a step's search runs with. */
export function proveOptions(p: Prove): BreakOptions {
  return { ...LESSON_PROVE_OPTIONS, ...p.options };
}

/**
 * The search a Prove it button runs, to the end, on this thread: the same
 * generator the worker steps. For a module's test, which asserts its claim at
 * seeds 1 to 5 by setting `seed` on the design.
 */
export function runProve(design: Topology, p: Prove): SearchResult {
  const it = searchSteps(searchDesign(design), p.goal, {
    ...proveOptions(p),
    remembered: [],
  });
  for (;;) {
    const step = it.next();
    if (step.done) return step.value;
  }
}

/** Names for the parts of a design, as the Break it panel says them. */
export function namesOf(topology: Topology): Names {
  const label = (id: string) => topology.nodes.find((n) => n.id === id)?.label ?? id;
  return {
    node: label,
    edge: (id) => {
      const e = topology.edges.find((x) => x.id === id);
      return e ? `the connection from ${label(e.from)} to ${label(e.to)}` : id;
    },
  };
}

/**
 * The step's sentence once the search is over, written from the result:
 * "Held across 150 fault schedules." or "Broke it. Crash Payments at 12s for
 * 5s." Nothing in it is typed by hand.
 */
export function proveLine(result: SearchResult, names: Names): string {
  switch (result.status) {
    case 'held':
      return `Held across ${result.tried} fault ${result.tried === 1 ? 'schedule' : 'schedules'}.`;
    case 'broke':
      return `Broke it. ${scheduleSentence(result.attacks, names)}`;
    case 'alreadyBroken':
      return 'Broke it with no faults at all.';
  }
}
