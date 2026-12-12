import { PRESETS } from '../../sim/presets';
import type { NodeConfig, Topology } from '../../sim/types';
import type { LearnStep, Question } from './types';

/* ------------------------------------------------------------------ *
 * Tiny verification-course questions, for the tests of the foundation
 * (courses, Prove it, the lost-write mark). Not part of the course: the
 * tests push them into QUESTIONS while they run.
 * ------------------------------------------------------------------ */

const CHECKOUT = (): Topology => {
  const p = PRESETS.find((x) => x.id === 'checkout');
  if (!p) throw new Error('no checkout preset');
  return structuredClone(p.topology);
};

/** The checkout design with one part's settings changed. */
export function withConfig(
  t: Topology,
  node: string,
  patch: Partial<NodeConfig>,
): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === node ? { ...n, config: { ...n.config, ...patch } } : n,
    ),
  };
}

const NO_WATCH = { watch: [], figs: [], facts: {}, why: '' } as const;

/** Few schedules, so a test is quick. The panel's own budget is 500. */
export const FIXTURE_BUDGET = 60;

const PROVE_GOAL = { metric: 'doubleCharges', max: 0 } as const;

/** Step one breaks (retries charge twice); step two holds (keys at Payments). */
export const PROVE_FIXTURE: Question = {
  id: 'fixture-prove',
  course: 'verify',
  name: 'Fixture: prove it',
  blurb: 'Try to break a checkout, then keys.',
  start: CHECKOUT,
  steps: [
    {
      id: 'break',
      name: 'Break it',
      banner: 'Press the button and watch the search.',
      prove: {
        label: 'Try to break it',
        goal: PROVE_GOAL,
        options: { budget: FIXTURE_BUDGET },
      },
      ...NO_WATCH,
    },
    {
      id: 'hold',
      name: 'Keys',
      banner: 'Payments has keys now.',
      setup: (t) => withConfig(t, 'pay', { idempotencyKeys: 1 }),
      prove: {
        label: 'Try again',
        goal: PROVE_GOAL,
        options: { budget: FIXTURE_BUDGET },
      },
      ...NO_WATCH,
    },
  ],
};

const LOST: NonNullable<LearnStep['facts']> = {
  n: { probe: { of: 'lostAcked' }, as: 'count' },
};

/** A store that says saved before disk, restarted by the what-if. */
export const LOST_FIXTURE: Question = {
  id: 'fixture-lost',
  course: 'verify',
  name: 'Fixture: saved, then gone',
  blurb: 'Restart a store that answers before disk.',
  start: () => withConfig(CHECKOUT(), 'orders', { flushEveryMs: 1000 }),
  steps: [
    {
      id: 'restart',
      name: 'Restart it',
      banner: 'Orders says saved before it is on disk.',
      act: {
        label: 'Open the shop',
        change: { kind: 'config', node: 'orders', patch: { flushEveryMs: 1000 } },
      },
      // Long enough for saved writes to be waiting on disk when the what-if restarts it.
      watch: [{ when: [{ probe: { of: 'goodput' }, atLeast: 1 }], holdMs: 3000 }],
      figs: [],
      facts: LOST,
      why: 'The shop is open.',
      whatIf: {
        label: 'Restart Orders',
        node: 'orders',
        fault: 'restart',
        opts: { downMs: 2000 },
        watch: [{ when: [{ probe: { of: 'lostAcked' }, atLeast: 1 }] }],
        facts: LOST,
        say: 'Lost {n}.',
      },
    },
  ],
};
