import { scheduleSentence, secs } from '../../components/breakCopy';
import type { Names } from '../../components/breakCopy';
import { DEFAULT_OPTIONS, searchDesign } from '../../sim/breakit';
import type { Attack, BreakOptions, SearchResult } from '../../sim/breakit';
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
      // A search with nothing left to draw tried every schedule there is, which is stronger than a full budget.
      return result.stoppedBy === 'exhausted'
        ? `Held across all ${result.tried} fault ${result.tried === 1 ? 'schedule' : 'schedules'} there are.`
        : `Held across ${result.tried} fault ${result.tried === 1 ? 'schedule' : 'schedules'}.`;
    case 'broke':
      return `Broke it. ${plainSchedule(result.attacks, names) ?? scheduleSentence(result.attacks, names)}`;
    case 'alreadyBroken':
      return 'Broke it with no faults at all.';
  }
}

/** A lone repeated-delivery break, in words a beginner can picture. Null for any other schedule. */
function plainSchedule(attacks: readonly Attack[], names: Names): string | null {
  const a = attacks.length === 1 ? attacks[0] : undefined;
  if (a?.kind !== 'duplicate') return null;
  const length = a.forMs === null ? '' : ` for ${secs(a.forMs)}`;
  return `At ${secs(a.atMs)} the network repeated ${Math.round(a.rate * 100)} in 100 requests on ${names.edge(a.target)}${length}.`;
}

/**
 * Where a break the search found bites, as a canvas mark: the part at the end of a
 * repeated or cut connection, or the faulted part itself. Null when nothing was found.
 */
export function proveMark(
  result: SearchResult,
  topology: Topology,
): { readonly node: string; readonly text: string } | null {
  if (result.status !== 'broke') return null;
  const a = result.attacks[0];
  if (!a) return null;
  const to = (id: string) => topology.edges.find((e) => e.id === id)?.to;
  const at = (id: string, text: string) =>
    topology.nodes.some((n) => n.id === id) ? { node: id, text } : null;
  switch (a.kind) {
    case 'duplicate': {
      const n = to(a.target);
      return n ? at(n, 'Repeated here') : null;
    }
    case 'cut': {
      const n = to(a.target);
      return n ? at(n, 'Cut here') : null;
    }
    case 'cut-replies': {
      const n = to(a.target);
      return n ? at(n, 'Answers lost here') : null;
    }
    case 'crash':
    case 'crash-instance':
      return at(a.target, 'Crashed here');
    case 'slow':
      return at(a.target, 'Slowed here');
    case 'errors':
      return at(a.target, 'Failing here');
    case 'pause':
      return at(a.target, 'Frozen here');
  }
}
