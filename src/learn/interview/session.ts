import type { SimSnapshot, Topology } from '../../sim/types';
import {
  formatCount,
  formatMs,
  formatPct,
  formatRateBare,
  NA,
} from '../../components/format';
import { findBottleneck } from '../bottleneck';
import {
  TASK_START,
  advanceTask,
  probeValue,
  type ExampleTask,
  type Probe,
  type TaskProgress,
} from '../exampleTask';
import type { Change, Fact, Facts, LearnStep, Question, Stage } from './types';

/* ------------------------------------------------------------------ *
 * A student's place in a question, as plain functions.
 *
 * No React and no timers. A step moves on only when the engine's own
 * readings say so (the tick rules of exampleTask.ts, one stage at a time),
 * and the sentence it then says is written from that same snapshot and kept,
 * so it does not change under the reader's eyes as the run carries on.
 * ------------------------------------------------------------------ */

export type Phase =
  /** A question is asked; the answer is hidden. */
  | 'predict'
  /** A choice is made; the button waits. */
  | 'do'
  /** The change is made; the engine is being watched. */
  | 'watch'
  /** The Can you break it? search is running, from a Prove it button. */
  | 'prove'
  /** The step ticked and its sentence is said. */
  | 'why'
  /** A what-if is running. */
  | 'ask'
  /** The what-if ticked and its sentence is said. */
  | 'asked';

export interface Session {
  readonly step: number;
  readonly phase: Phase;
  /** The choice made, or null. */
  readonly pick: number | null;
  readonly progress: TaskProgress;
  /** Highest value seen of each peak fact since the watch began. */
  readonly peaks: Readonly<Record<string, number>>;
  /** Highest value seen of each `before` fact while the student read, before the button. */
  readonly lead: Readonly<Record<string, number>>;
  /** The figures handed on from the step before, kept so starting the step again keeps them. */
  readonly carry: Readonly<Record<string, number>>;
  /** The step's sentence, written when it ticked. */
  readonly why: string | null;
  /** The what-if's sentence, written when it ticked. */
  readonly said: string | null;
  /** Where the break the search found bites, drawn on the canvas with the sentence. */
  readonly found: { readonly node: string; readonly text: string } | null;
}

/** A step opened, ready for the student. */
export function enter(q: Question, step: number, prev?: Session): Session {
  const s = q.steps[step];
  const carry = carried(s, prev, step);
  const phase: Phase = s?.predict ? 'predict' : s?.act || s?.prove ? 'do' : 'watch';
  return {
    step,
    phase,
    pick: null,
    progress: TASK_START,
    peaks: {},
    lead: carry,
    carry,
    why: null,
    said: null,
    found: null,
  };
}

/** The figures the step just before ended on, for the `before` facts that name them. */
function carried(
  s: LearnStep | undefined,
  prev: Session | undefined,
  step: number,
): Readonly<Record<string, number>> {
  if (!s || !prev) return {};
  if (prev.step === step) return prev.carry;
  if (prev.step !== step - 1) return {};
  const out: Record<string, number> = {};
  for (const [name, fact] of Object.entries(s.facts)) {
    if ('first' in fact || !fact.before || !fact.carry) continue;
    const v = prev.peaks[fact.carry];
    if (v !== undefined) out[name] = v;
  }
  return out;
}

/** The student chose an answer. Choosing again before pressing the button is allowed. */
export function choose(s: Session, i: number): Session {
  if (s.phase !== 'predict' && s.phase !== 'do') return s;
  return { ...s, pick: i, phase: 'do' };
}

/** The button was pressed: watch the engine from now. */
export function acted(s: Session): Session {
  if (s.phase !== 'do' && s.phase !== 'predict') return s;
  // What was seen while the student read carries into the sentence, as `before` facts.
  return { ...s, phase: 'watch', progress: TASK_START, peaks: s.lead };
}

/** The Prove it button was pressed: the search runs, and the engine is not watched. */
export function proving(s: Session): Session {
  if (s.phase !== 'do' && s.phase !== 'predict') return s;
  return { ...s, phase: 'prove', progress: TASK_START, peaks: {} };
}

/** The search finished: the step ticks, and its sentence is the measured result. */
export function proved(
  s: Session,
  line: string,
  found: Session['found'] = null,
): Session {
  if (s.phase !== 'prove') return s;
  return { ...s, phase: 'why', why: line, found };
}

/** The what-if was pressed. */
export function asked(s: Session): Session {
  if (s.phase !== 'why') return s;
  return { ...s, phase: 'ask', progress: TASK_START, peaks: {}, said: null };
}

/* ---------------- the design a step starts from ---------------- */

/** One change applied to a design, as the card's button would. */
export function applyChange(t: Topology, c: Change): Topology {
  if (c.kind === 'build') return c.build(t);
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === c.node ? { ...n, config: { ...n.config, ...c.patch } } : n,
    ),
  };
}

/**
 * The design on the canvas when a step opens: the question's start, with
 * every earlier step's setup and button applied in order, then this step's
 * own setup. Built from the steps rather than stored, so a step cannot
 * start from something the one before it did not make.
 */
export function designAt(q: Question, step: number): Topology {
  let t = q.start();
  for (let j = 0; j <= step; j++) {
    const s = q.steps[j];
    if (!s) break;
    if (s.setup) t = s.setup(t);
    if (j < step && s.act) t = applyChange(t, s.act.change);
  }
  // A verification lesson shows its own marks. The example's written note names the answer.
  if (q.course === 'verify' && t.annotations) {
    const { annotations: _notes, ...rest } = t;
    return rest;
  }
  return t;
}

/* ---------------- measured sentences ---------------- */

function lowerFirst(label: string): string {
  // "API server" keeps its capitals; "Database" reads as "database".
  return /^[A-Z]{2}/.test(label)
    ? label
    : label.charAt(0).toLowerCase() + label.slice(1);
}

/** A whole number with thousands separators, 8,131 not 8131. */
function groupWhole(v: number): string {
  return Math.round(v).toLocaleString('en-US');
}

function write(v: number | null, as: 'pct' | 'rate' | 'ms' | 'count'): string {
  if (v === null) return NA;
  switch (as) {
    case 'pct':
      return formatPct(v);
    case 'rate':
      // Whole numbers with separators from a thousand up: "1k" is vague for a beginner.
      return v >= 1000 ? groupWhole(v) : formatRateBare(v);
    case 'ms':
      return formatMs(v);
    case 'count':
      return v >= 1000 ? groupWhole(v) : formatCount(Math.round(v));
  }
}

function numberOf(
  fact: Exclude<Fact, { first: true }>,
  name: string,
  facts: Facts,
  peaks: Readonly<Record<string, number>>,
  topology: Topology,
  snapshot: SimSnapshot,
): number | null {
  const v =
    fact.peak || fact.before
      ? (peaks[name] ?? null)
      : probeValue(fact.probe, topology, snapshot);
  // A reading that cannot honestly exceed another one is held to it.
  const cap = fact.cap ? facts[fact.cap] : undefined;
  if (v === null || !cap || 'first' in cap) return v;
  const top = numberOf(cap, fact.cap ?? '', facts, peaks, topology, snapshot);
  return top === null ? v : Math.min(v, top);
}

function valueOf(
  fact: Fact,
  name: string,
  facts: Facts,
  peaks: Readonly<Record<string, number>>,
  topology: Topology,
  snapshot: SimSnapshot,
): string {
  if ('first' in fact) {
    const v = findBottleneck(topology, snapshot);
    if (v.kind !== 'problem') return NA;
    const label = topology.nodes.find((n) => n.id === v.nodeId)?.label;
    return label ? lowerFirst(label) : NA;
  }
  return write(numberOf(fact, name, facts, peaks, topology, snapshot), fact.as);
}

/** A template with every `{name}` read from this snapshot. */
export function say(
  template: string,
  facts: Facts,
  peaks: Readonly<Record<string, number>>,
  topology: Topology,
  snapshot: SimSnapshot,
): string {
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const fact = facts[name];
    return fact ? valueOf(fact, name, facts, peaks, topology, snapshot) : NA;
  });
}

/* ---------------- moving on from a snapshot ---------------- */

function taskOf(stages: readonly Stage[]): ExampleTask {
  return {
    presetId: '',
    goal: '',
    learned: '',
    steps: stages.map((st) => ({ text: '', when: st.when, holdMs: st.holdMs })),
  };
}

function withPeaks(
  facts: Facts,
  peaks: Readonly<Record<string, number>>,
  topology: Topology,
  snapshot: SimSnapshot,
  kind: 'peak' | 'before' = 'peak',
): Readonly<Record<string, number>> {
  let out: Record<string, number> | null = null;
  for (const [name, fact] of Object.entries(facts)) {
    if ('first' in fact || !fact[kind]) continue;
    const v = probeValue(fact.probe, topology, snapshot);
    if (v === null) continue;
    if (v > (peaks[name] ?? Number.NEGATIVE_INFINITY)) {
      out ??= { ...peaks };
      out[name] = v;
    }
  }
  return out ?? peaks;
}

/**
 * Move a session on by one snapshot. Returns the same object when nothing
 * changed, so a caller can skip the update and a render-time caller comes to
 * rest after one pass.
 */
export function advanceSession(
  s: Session,
  step: LearnStep,
  topology: Topology,
  snapshot: SimSnapshot,
): Session {
  if (s.phase === 'predict' || s.phase === 'do') {
    const lead = withPeaks(step.facts, s.lead, topology, snapshot, 'before');
    return lead === s.lead ? s : { ...s, lead };
  }
  if (s.phase !== 'watch' && s.phase !== 'ask') return s;
  const watching = s.phase === 'watch';
  const what = step.whatIf;
  const stages = watching ? step.watch : (what?.watch ?? []);
  const facts = watching ? step.facts : (what?.facts ?? {});
  const peaks = withPeaks(facts, s.peaks, topology, snapshot);
  const progress = advanceTask(taskOf(stages), s.progress, topology, snapshot);
  if (progress.step >= stages.length) {
    const text = say(
      watching ? step.why : (what?.say ?? ''),
      facts,
      peaks,
      topology,
      snapshot,
    );
    return watching
      ? { ...s, phase: 'why', progress, peaks, why: text }
      : { ...s, phase: 'asked', progress, peaks, said: text };
  }
  if (progress === s.progress && peaks === s.peaks) return s;
  return { ...s, progress, peaks };
}

/** Was the pick the one the engine bears out? Null when there was nothing to pick. */
export function pickedRight(s: Session, step: LearnStep): boolean | null {
  if (!step.predict || s.pick === null) return null;
  return s.pick === step.predict.answer;
}

/* ---------------- game feel ---------------- */

/** One-word cheers for a right guess, picked by step so a run is the same every time. */
export const CHEERS: readonly string[] = [
  'Nice',
  'Spot on',
  'Yes',
  'Got it',
  'Right on',
];

export function cheerFor(step: number): string {
  return CHEERS[((step % CHEERS.length) + CHEERS.length) % CHEERS.length] ?? 'Nice';
}

/** The part a set of readings is about: the first one that names a part. */
function firstNode(
  facts: Facts,
  figs: readonly { readonly probe: Probe }[],
): string | null {
  for (const f of Object.values(facts)) {
    if (!('first' in f) && 'node' in f.probe) return f.probe.node;
  }
  for (const f of figs) if ('node' in f.probe) return f.probe.node;
  return null;
}

/**
 * The part the canvas should ring: while a step is watched and after its why,
 * the part its first reading is about; for a what-if, the part it is done to.
 * Null when the step has no obvious part, or the part is not on the canvas.
 */
export function ringOf(s: Session, step: LearnStep, topology: Topology): string | null {
  let id: string | null = null;
  if (s.phase === 'watch' || s.phase === 'why')
    id = step.ring ?? firstNode(step.facts, step.figs);
  else if (s.phase === 'ask') id = step.whatIf?.node ?? null;
  else if (s.phase === 'asked') id = step.whatIf?.ring ?? step.whatIf?.node ?? null;
  return id !== null && topology.nodes.some((n) => n.id === id) ? id : null;
}

/** Does this what-if break something on purpose, by putting a fault on a part? */
export function breaksThings(step: LearnStep): boolean {
  return step.whatIf?.fault !== undefined;
}
