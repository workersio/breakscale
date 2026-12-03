import type { FailureKind, FailureOpts, NodeConfig, Topology } from '../../sim/types';
import type { Cond, Fig, Probe } from '../exampleTask';

/* ------------------------------------------------------------------ *
 * An interview question as data.
 *
 * A question is a list of steps. Each step adds one piece to the design and
 * teaches one idea. Nothing here says what the result of a step will be:
 * copy holds `{name}` holes, and every hole is read from the live snapshot
 * at the moment the step ticks.
 * ------------------------------------------------------------------ */

/** The faults the inspector's buttons can put on a part. */
export type NodeFault = Exclude<FailureKind, 'partition'>;

/** How a measured value is written into a sentence. */
export type FactFormat = 'pct' | 'rate' | 'ms' | 'count';

/** One number (or name) a sentence reads from the run. */
export type Fact =
  /** A reading, written as `as`. `peak` keeps the highest value seen while watching. */
  | { readonly probe: Probe; readonly as: FactFormat; readonly peak?: boolean }
  /** The part the engine says is holding the system back, by name. */
  | { readonly first: true };

export type Facts = Readonly<Record<string, Fact>>;

/** Conditions that must hold, for `holdMs` of simulated time, to move on. */
export interface Stage {
  readonly when: readonly Cond[];
  readonly holdMs?: number;
}

/** What a step's button does to the design. */
export type Change =
  /** Set a part's settings in place, so the run carries on. */
  | {
      readonly kind: 'config';
      readonly node: string;
      readonly patch: Partial<NodeConfig>;
    }
  /** Put a bigger design on the canvas and start the run again. */
  | { readonly kind: 'build'; readonly build: (t: Topology) => Topology };

export interface Predict {
  /** One short question. */
  readonly ask: string;
  /** Two or three choices. */
  readonly choices: readonly string[];
  /** The index of the one the engine bears out. */
  readonly answer: number;
}

export interface WhatIf {
  /** The button: "What if the cache restarts?" */
  readonly label: string;
  readonly node: string;
  readonly fault: NodeFault;
  readonly opts?: FailureOpts;
  /** Stages to watch, in order; the last one ticking ends the what-if. */
  readonly watch: readonly Stage[];
  readonly figs?: readonly Fig[];
  readonly facts: Facts;
  /** One sentence, with `{name}` holes. */
  readonly say: string;
}

export interface LearnStep {
  readonly id: string;
  /** Two or three words, for the step strip. */
  readonly name: string;
  /** One or two short sentences: what we are doing and why. */
  readonly banner: string;
  /** Applied when the step opens, before anything is asked: the problem to look at. */
  readonly setup?: (t: Topology) => Topology;
  readonly predict?: Predict;
  /** The one button. A step without one starts watching as soon as it opens. */
  readonly act?: { readonly label: string; readonly change: Change };
  readonly watch: readonly Stage[];
  readonly figs: readonly Fig[];
  readonly facts: Facts;
  /** One sentence, with `{name}` holes, said once the step has ticked. */
  readonly why: string;
  readonly whatIf?: WhatIf;
}

export interface Question {
  readonly id: string;
  /** "Design a URL shortener" */
  readonly name: string;
  /** One line under the name. */
  readonly blurb: string;
  /** The design before the first step. */
  readonly start: () => Topology;
  readonly steps: readonly LearnStep[];
}

/** A question that is not ready yet, shown as "coming soon". */
export interface UpcomingQuestion {
  readonly id: string;
  readonly name: string;
}
