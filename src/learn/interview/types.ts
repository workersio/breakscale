import type { BreakOptions } from '../../sim/breakit';
import type { Goal } from '../../sim/challenge';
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
  /**
   * A reading, written as `as`. `peak` keeps the highest value seen while
   * watching. `before` keeps the highest value seen while the student read,
   * before the button, so a sentence can set the state they guessed about
   * beside the new one.
   */
  | {
      readonly probe: Probe;
      readonly as: FactFormat;
      readonly peak?: boolean;
      readonly before?: boolean;
      /**
       * With `before`: the name of a `peak` fact in the step just before. Its final
       * value starts this one, so the "from" figure is the one the student was just shown.
       */
      readonly carry?: string;
      /** Name of another fact this one may not exceed, such as served against sent. */
      readonly cap?: string;
    }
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
  /** The part the result is about, when it is not the one the button acts on. */
  readonly ring?: string;
  /** A fault put on the part, as the inspector's buttons do. */
  readonly fault?: NodeFault;
  readonly opts?: FailureOpts;
  /** Or a setting changed in place, so the run carries on. One of the two is given. */
  readonly patch?: Partial<NodeConfig>;
  /** Stages to watch, in order; the last one ticking ends the what-if. */
  readonly watch: readonly Stage[];
  readonly figs?: readonly Fig[];
  readonly facts: Facts;
  /** One sentence, with `{name}` holes. */
  readonly say: string;
}

/** A link out, always opened in a new tab. */
export interface Ref {
  /** The words the link carries. */
  readonly text: string;
  readonly href: string;
}

/** A line interviewers often ask, with a short answer hint, shown after a step's why. */
export interface Interviewer {
  readonly ask: string;
  readonly hint: string;
}

/** What the last step says about the limits of the simulator and where to read on. */
export interface WrapUp {
  /** One plain sentence each, with a link to where it is taught. */
  readonly cannotShow: readonly { readonly say: string; readonly ref: Ref }[];
  readonly reading: readonly { readonly ref: Ref; readonly note: string }[];
}

/** A figure quoted from a named source, never measured here. */
export interface Quoted {
  /** "ByteByteGo assumes" */
  readonly by: string;
  readonly say: string;
  readonly ref: Ref;
}

/** The screen before the first step: what the system must do, and rough sizes. */
export interface Intro {
  readonly title: string;
  /**
   * The one big line under "what it must do": the scale in a few words, such as
   * "About 100 million new links a month". A quoted size, never measured here.
   * The first quoted size stands in when it is missing.
   */
  readonly headline?: string;
  readonly does: readonly string[];
  /** How well it must do it, as one named source states it. */
  readonly how: { readonly by: Ref; readonly lines: readonly string[] };
  readonly quoted: readonly Quoted[];
  /** One line on how to get from per day to per second, and which side to design for. */
  readonly method: string;
  /** What this path is for, as Hello Interview frames it. */
  readonly framing: { readonly say: string; readonly ref: Ref };
}

/**
 * A "Prove it" button: runs the real Can you break it? search on the design as
 * it stands, for one correctness goal, and says what it measured. A step that
 * has one sets `watch: []`, `figs: []`, `facts: {}` and `why: ''`: the card
 * shows the search's own progress while it runs, and the step ticks, with the
 * result line as its sentence, when the search finishes.
 */
export interface Prove {
  /** The button: "Try to break it". */
  readonly label: string;
  /** What must hold, such as `{ metric: 'doubleCharges', max: 0 }`. */
  readonly goal: Goal;
  /** Search settings over `LESSON_PROVE_OPTIONS`, such as a smaller budget or fewer kinds of fault. */
  readonly options?: Partial<BreakOptions>;
}

export interface LearnStep {
  readonly id: string;
  /** Two or three words, for the step strip. */
  readonly name: string;
  /** One or two short sentences: what we are doing and why. */
  readonly banner: string;
  /** Applied when the step opens, before anything is asked: the problem to look at. */
  readonly setup?: (t: Topology) => Topology;
  /** The part to ring, when the first reading's part is not the story. */
  readonly ring?: string;
  readonly predict?: Predict;
  /** The one button, when the step runs the search instead of changing the design. */
  readonly prove?: Prove;
  /** The one button. A step without one starts watching as soon as it opens. */
  readonly act?: { readonly label: string; readonly change: Change };
  readonly watch: readonly Stage[];
  readonly figs: readonly Fig[];
  readonly facts: Facts;
  /** One sentence, with `{name}` holes, said once the step has ticked. */
  readonly why: string;
  readonly whatIf?: WhatIf;
  /** "Interviewers often ask...", shown once the step has said its why. */
  readonly interviewers?: Interviewer;
  /** Only the last step: the limits of the simulator, and further reading. */
  readonly wrapUp?: WrapUp;
}

/** The two courses the picker offers. */
export type Course = 'design' | 'verify';

export interface Question {
  readonly id: string;
  /** Which course it belongs to. 'design' when absent. */
  readonly course?: Course;
  /** "Design a URL shortener" */
  readonly name: string;
  /** One line under the name. */
  readonly blurb: string;
  /** The screen before the first step. */
  readonly intro?: Intro;
  /** The design before the first step. */
  readonly start: () => Topology;
  readonly steps: readonly LearnStep[];
  /**
   * The canvas badge for work done twice, in this question's words: "Booked
   * twice" for a room. "Charged twice" when absent.
   */
  readonly twiceLabel?: string;
}
