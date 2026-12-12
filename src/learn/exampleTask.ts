import type { FailureKind, NodeConfig, SimSnapshot, Topology } from '../sim/types';
import {
  formatCount,
  formatMs,
  formatPct,
  formatRateBare,
  healthOfErr,
  healthOfLatency,
  healthOfLoad,
  type Health,
} from '../components/format';
import { MIN_RATE, readParts, type Reading } from './bottleneck';
import { offeredLoad } from './pathProgress';
import { totalSlots } from './tourSteps';

/* ------------------------------------------------------------------ *
 * An example's task: a goal and a few steps, each ticked off from what the
 * engine measures, never from a timer.
 *
 * Steps go in order. Only the current one is checked, and once ticked a
 * step stays ticked, so a reading that wobbles after the student has seen
 * it does not take the tick back. A step that names a state the system has
 * to be in ("Database is full") holds it for a few seconds of simulated
 * time first, because a part near its limit fills for a moment and clears
 * now and then at loads where nothing is wrong.
 * ------------------------------------------------------------------ */

/** Config fields a step may read, all plain numbers. */
export type NumericField = {
  [K in keyof NodeConfig]-?: NonNullable<NodeConfig[K]> extends number ? K : never;
}[keyof NodeConfig];

/** One live number a step reads, from the topology or the latest snapshot. */
export type Probe =
  /** Total load the clients offer, requests a second. */
  | { readonly of: 'load' }
  /** System share of requests lost, 0..1. */
  | { readonly of: 'failing' }
  /** System p99, ms. */
  | { readonly of: 'p99' }
  /** Share of the part's slots (or connections) in use, 0..1. */
  | { readonly of: 'busy'; readonly node: string }
  /** Requests waiting in the part's line. */
  | { readonly of: 'waiting'; readonly node: string }
  /** Work the part turned away that it did not choose to refuse, a second. */
  | { readonly of: 'turnedAway'; readonly node: string }
  /** Work a gate refused on purpose, a second. */
  | { readonly of: 'refused'; readonly node: string }
  /** Messages a stream's readers are behind, summed over groups. */
  | { readonly of: 'behind'; readonly node: string }
  /** Messages one reader group of a stream is behind, by the order of its edges from the stream (0 is the first). */
  | { readonly of: 'behindGroup'; readonly node: string; readonly group: number }
  /** Messages a stream removed by retention, a second. */
  | { readonly of: 'expired'; readonly node: string }
  /** Total slots, `capacity * instances`, as set. */
  | { readonly of: 'slots'; readonly node: string }
  /** Instances running now, which an autoscaler changes. */
  | { readonly of: 'running'; readonly node: string }
  /** Connections open now. */
  | { readonly of: 'connections'; readonly node: string }
  /** Requests the part finished, a second. */
  | { readonly of: 'served'; readonly node: string }
  /** Work offered to the part, a second, including what it later turns away. */
  | { readonly of: 'arriving'; readonly node: string }
  /** Files a transcoder farm sent on to storage, a second. */
  | { readonly of: 'output'; readonly node: string }
  /** Share of a cache's reads it answered itself, 0..1. */
  | { readonly of: 'hits'; readonly node: string }
  /** Share of a replica set's reads answered by a copy that was behind, 0..1. */
  | { readonly of: 'stale'; readonly node: string }
  /** A rate limiter's admissions a second: requests that spent a token. */
  | { readonly of: 'admitted'; readonly node: string }
  /** Load shedder: admitted or shed a second, by priority. */
  | {
      readonly of: 'highAdmitted' | 'highShed' | 'lowAdmitted' | 'lowShed';
      readonly node: string;
    }
  /** Deliveries a second a pub/sub topic makes, summed over its subscribers. */
  | { readonly of: 'deliveries'; readonly node: string }
  /** Links a key-tracking cache holds right now. */
  | { readonly of: 'cachedKeys'; readonly node: string }
  /** Messages a retry queue delivered downstream, a second. */
  | { readonly of: 'delivered'; readonly node: string }
  /** Failed attempts a retry queue tried again, a second. */
  | { readonly of: 'redelivering'; readonly node: string }
  /** Messages that ran out of tries on a retry queue, a second. */
  | { readonly of: 'deadRate'; readonly node: string }
  /** Messages on a retry queue's dead letter shelf, since the run began. */
  | { readonly of: 'deadLetters'; readonly node: string }
  /** Share of the messages this retry queue has finished with that ran out of tries, 0..1. */
  | { readonly of: 'deadShare'; readonly node: string }
  /** Urgent requests a load shedder let through, a second. */
  | { readonly of: 'highKept'; readonly node: string }
  /** Urgent requests a load shedder turned away, a second. */
  | { readonly of: 'highRefused'; readonly node: string }
  /** Low priority requests a load shedder turned away, a second. */
  | { readonly of: 'lowRefused'; readonly node: string }
  /**
   * Sends `node` has finished beyond the messages `against`, a retry queue,
   * has handed on and had answered, counted since the run began. A message
   * sent twice is one extra.
   */
  | { readonly of: 'repeats'; readonly node: string; readonly against: string }
  /** Requests answered well across the whole system, a second. */
  | { readonly of: 'goodput' }
  /** A sharded store's average shard, 0..1, beside its busiest. */
  | { readonly of: 'shardAverage'; readonly node: string }
  /** Writes a store has said are saved that are not on disk yet. */
  | { readonly of: 'unsaved'; readonly node: string }
  /** Writes lost the last time the whole store went down. */
  | { readonly of: 'lostInCrash'; readonly node: string }
  /** A sharded store's busiest shard, 0..1. */
  | { readonly of: 'hottestShard'; readonly node: string }
  /** A sharded store's quietest shard, 0..1. */
  | { readonly of: 'coolestShard'; readonly node: string }
  /** 1 while a breaker is open, else 0. */
  | { readonly of: 'breakerOpen'; readonly node: string }
  /** 1 while the part has this fault, else 0. */
  | { readonly of: 'fault'; readonly node: string; readonly kind: FailureKind }
  /**
   * Payments charged more than once among recent settled requests. Needs a
   * reader set by the host (see `setDoubleChargeReader`); null without one.
   */
  | { readonly of: 'doubleCharges' }
  /**
   * Reads that got an older value than one already confirmed, among recent
   * settled reads. Needs a reader set by the host (see `setOldReadReader`);
   * null without one.
   */
  | { readonly of: 'oldReads' }
  /**
   * Writes a client was told were saved that were lost before they were safe,
   * among recent writes. Needs a reader set by the host (see
   * `setLostAckedReader`); null without one.
   */
  | { readonly of: 'lostAcked' }
  /** Writes a store said were saved that its last restart lost, as the part reports. */
  | { readonly of: 'lostInLastCrash'; readonly node: string }
  /** A setting, as the inspector edits it. */
  | { readonly of: 'setting'; readonly node: string; readonly field: NumericField };

/** A probe's value compared to a bound. Both bounds may be given. */
export interface Cond {
  readonly probe: Probe;
  readonly atLeast?: number;
  /** Strictly below. */
  readonly below?: number;
}

/** What a step's button does. */
export type TaskAction =
  | { readonly kind: 'load'; readonly rps: number }
  | { readonly kind: 'select'; readonly node: string };

/** A number the card shows live beside a step, labelled in words. */
export interface Fig {
  readonly probe: Probe;
  readonly label: string;
}

export interface TaskStep {
  /** What to do or watch, in one sentence. */
  readonly text: string;
  /** All must hold for the step to tick. */
  readonly when: readonly Cond[];
  /** Simulated time they must hold for, in ms. Zero ticks at once. */
  readonly holdMs?: number;
  readonly action?: TaskAction;
  /** The part to ring on the canvas while this is the current step. */
  readonly ring?: string;
  /**
   * The inspector field the step asks to change, by its label, ringed once
   * the part is selected so the student need not hunt for it.
   */
  readonly field?: string;
  /** The live numbers shown while this is the current step. */
  readonly figs?: readonly Fig[];
  /**
   * A detour the student may skip: when the step after it ticks first, this
   * one is passed over and shown as skipped, never as done. For "try the
   * wrong fix first", which a student who goes straight to the right one
   * could otherwise never tick.
   */
  readonly optional?: boolean;
}

export interface ExampleTask {
  readonly presetId: string;
  /** The goal, in one line. */
  readonly goal: string;
  readonly steps: readonly TaskStep[];
  /** One line for "What you learned", shown once every step is ticked. */
  readonly learned: string;
}

/** Where a student is in a task. `step === steps.length` means done. */
export interface TaskProgress {
  readonly step: number;
  /**
   * Simulated time the current step's conditions have held, counted from
   * the first snapshot they held in, so one snapshot alone is zero.
   */
  readonly heldMs: number;
  /** They held in the last snapshot read. */
  readonly holding: boolean;
  /** Sim time of the last snapshot read, or null before the first. */
  readonly lastMs: number | null;
  /** Optional steps passed over, by index. */
  readonly skipped: readonly number[];
}

export const TASK_START: TaskProgress = {
  step: 0,
  heldMs: 0,
  holding: false,
  lastMs: null,
  skipped: [],
};

/**
 * The most one snapshot can add to a hold. Snapshots arrive ten a second,
 * so a bigger gap is a tab back from the background or a fast-forward, and
 * a second of it is all that counts, as in `PathProgress`.
 */
const MAX_STEP_MS = 1000;

/** The readings of one snapshot, worked out once and only if a probe asks. */
class Readings {
  private byId: Map<string, Reading> | null = null;
  private readonly topology: Topology;
  private readonly snapshot: SimSnapshot;
  constructor(topology: Topology, snapshot: SimSnapshot) {
    this.topology = topology;
    this.snapshot = snapshot;
  }
  of(id: string): Reading | undefined {
    if (!this.byId) {
      this.byId = new Map();
      for (const r of readParts(this.topology, this.snapshot))
        this.byId.set(r.node.id, r);
    }
    return this.byId.get(id);
  }
}

function sum(list: readonly number[] | undefined): number {
  let s = 0;
  for (const v of list ?? []) s += v;
  return s;
}

type DoubleChargeReader = (snapshot: SimSnapshot) => number | null;
let doubleChargeReader: DoubleChargeReader | null = null;

/**
 * The snapshot has no count of repeated charges, only the engine's operation
 * log does, so whoever holds the engine says how to read it (see
 * `interview/doubleCharges.ts`). Pass null to clear it.
 */
export function setDoubleChargeReader(reader: DoubleChargeReader | null): void {
  doubleChargeReader = reader;
}

let oldReadReader: DoubleChargeReader | null = null;

/**
 * Like the double charge reader: the snapshot has no count of reads that
 * missed a confirmed write, only the operation log does (see
 * `interview/oldReads.ts`). Pass null to clear it.
 */
export function setOldReadReader(reader: DoubleChargeReader | null): void {
  oldReadReader = reader;
}

let lostAckedReader: DoubleChargeReader | null = null;

/**
 * Like the double charge reader: only the operation log knows which saved
 * writes were lost (see `interview/lostWrites.ts`). Pass null to clear it.
 */
export function setLostAckedReader(reader: DoubleChargeReader | null): void {
  lostAckedReader = reader;
}

/** A probe's value now, or null when the part is gone or has not reported. */
export function probeValue(
  probe: Probe,
  topology: Topology,
  snapshot: SimSnapshot,
  readings: Readings = new Readings(topology, snapshot),
): number | null {
  switch (probe.of) {
    case 'load':
      return offeredLoad(topology);
    case 'failing':
      return snapshot.system.errorRate;
    case 'p99':
      return snapshot.system.p99;
    case 'goodput':
      return snapshot.system.goodputRps;
    case 'slots':
      return topology.nodes.some((n) => n.id === probe.node)
        ? totalSlots(topology, probe.node)
        : null;
    case 'setting': {
      const v = topology.nodes.find((n) => n.id === probe.node)?.config[probe.field];
      return typeof v === 'number' ? v : null;
    }
    case 'doubleCharges':
      return doubleChargeReader ? doubleChargeReader(snapshot) : null;
    case 'oldReads':
      return oldReadReader ? oldReadReader(snapshot) : null;
    case 'lostAcked':
      return lostAckedReader ? lostAckedReader(snapshot) : null;
    case 'fault':
      return snapshot.activeFailures.some(
        (f) => f.nodeId === probe.node && f.kind === probe.kind,
      )
        ? 1
        : 0;
    default:
      break;
  }
  const s = snapshot.nodes[probe.node];
  if (!s) return null;
  switch (probe.of) {
    case 'busy':
      return readings.of(probe.node)?.fill ?? null;
    case 'waiting':
      return readings.of(probe.node)?.line ?? null;
    case 'turnedAway':
      return readings.of(probe.node)?.refused ?? null;
    case 'refused':
      return (
        s.shedRate +
        (s.rejectedRate ?? 0) +
        (s.throttledRate ?? 0) +
        (s.bulkheadRejectedRate ?? 0)
      );
    case 'behind':
      return s.consumerLagByGroup ? sum(s.consumerLagByGroup) : (s.consumerLag ?? null);
    case 'behindGroup':
      return s.consumerLagByGroup?.[probe.group] ?? null;
    case 'expired':
      return s.retentionDropRate ?? 0;
    case 'running':
      return s.instances ?? null;
    case 'connections':
      return s.connectionsOpen ?? null;
    case 'served':
      return s.throughput;
    case 'arriving':
      return s.arrivalRate;
    case 'output':
      return s.outputRate ?? null;
    case 'hits':
      return s.hitRate;
    case 'deliveries':
      return s.publishAmplification ?? null;
    case 'cachedKeys':
      return s.cachedKeys ?? null;
    case 'delivered':
      return s.deliveredRate ?? null;
    case 'redelivering':
      return s.redeliveryRate ?? null;
    case 'deadRate':
      return s.deadLetterRate ?? null;
    case 'deadLetters':
      return s.deadLetters ?? null;
    case 'deadShare':
      return s.totalCompleted > 0 ? (s.deadLetters ?? 0) / s.totalCompleted : null;
    case 'highKept':
      return s.highAdmittedRate ?? null;
    case 'highRefused':
      return s.highSheddedRate ?? null;
    case 'lowRefused':
      return s.lowSheddedRate ?? null;
    case 'repeats': {
      const q = snapshot.nodes[probe.against];
      if (!q) return null;
      const handedOn = q.totalCompleted - q.queued - q.inFlight;
      return Math.max(0, s.totalCompleted - handedOn);
    }
    case 'lostInLastCrash':
      return s.lostInLastCrash ?? 0;
    case 'admitted':
      return s.admittedRate ?? null;
    case 'highAdmitted':
      return s.highAdmittedRate ?? null;
    case 'highShed':
      return s.highSheddedRate ?? null;
    case 'lowAdmitted':
      return s.lowAdmittedRate ?? null;
    case 'lowShed':
      return s.lowSheddedRate ?? null;
    case 'stale':
      return topology.nodes.some((n) => n.id === probe.node && n.kind === 'replica')
        ? s.staleReadRate
        : null;
    case 'shardAverage': {
      const list = s.shardUtilization;
      return list.length > 0 ? sum(list) / list.length : null;
    }
    case 'breakerOpen':
      return s.breakerState === 'open' ? 1 : 0;
    case 'unsaved':
      return s.unflushedWrites ?? 0;
    case 'lostInCrash':
      return s.lostInLastCrash ?? 0;
    case 'hottestShard':
      return s.shardUtilization.length > 0 ? Math.max(...s.shardUtilization) : null;
    case 'coolestShard':
      return s.shardUtilization.length > 0 ? Math.min(...s.shardUtilization) : null;
  }
}

function holds(cond: Cond, v: number | null): boolean {
  if (v === null) return false;
  if (cond.atLeast !== undefined && v < cond.atLeast) return false;
  if (cond.below !== undefined && v >= cond.below) return false;
  return true;
}

/** Do all of a step's conditions hold in this snapshot? */
export function stepHolds(
  step: TaskStep,
  topology: Topology,
  snapshot: SimSnapshot,
): boolean {
  const readings = new Readings(topology, snapshot);
  return step.when.every((c) =>
    holds(c, probeValue(c.probe, topology, snapshot, readings)),
  );
}

/**
 * Move a task on by one snapshot. Returns the same object when nothing
 * changed, so a caller can skip the update and a render-time caller comes
 * to rest after one pass.
 */
export function advanceTask(
  task: ExampleTask,
  progress: TaskProgress,
  topology: Topology,
  snapshot: SimSnapshot,
): TaskProgress {
  let { step, heldMs, holding, skipped } = progress;
  if (step >= task.steps.length) return progress;
  const now = snapshot.system.timeMs;
  // A reset engine starts its clock again; a smaller time is a new run.
  const fresh = progress.lastMs === null || now < progress.lastMs;
  if (fresh) {
    heldMs = 0;
    holding = false;
  }
  let dt = fresh ? 0 : Math.min(now - (progress.lastMs ?? now), MAX_STEP_MS);
  // Steps that hold at once tick together; a held step waits for its time.
  while (step < task.steps.length) {
    const current = task.steps[step];
    if (!current) break;
    let target = step;
    if (!stepHolds(current, topology, snapshot)) {
      const after = task.steps[step + 1];
      if (current.optional && after && stepHolds(after, topology, snapshot)) {
        target = step + 1;
      } else {
        heldMs = 0;
        holding = false;
        break;
      }
    }
    // The time since the last snapshot counts only if it held there too.
    if (holding) heldMs += dt;
    holding = true;
    dt = 0;
    if (heldMs < (task.steps[target]?.holdMs ?? 0)) break;
    if (target > step) skipped = [...skipped, step];
    step = target + 1;
    heldMs = 0;
    holding = false;
  }
  if (
    step === progress.step &&
    heldMs === progress.heldMs &&
    holding === progress.holding &&
    now === progress.lastMs
  ) {
    return progress;
  }
  return { step, heldMs, holding, lastMs: now, skipped };
}

/* ---------------- what the card shows ---------------- */

/**
 * Settings the inspector shows as a percentage, 0..1 underneath. A figure
 * reads the same way as the slider beside it: "30%", never "0.3".
 */
const SHARE_FIELDS: ReadonlySet<NumericField> = new Set<NumericField>([
  'hitRate',
  'readFraction',
  'hotKeyFraction',
  'errorRate',
  'targetUtil',
  'errorThreshold',
]);

/** One live figure, formatted: "12/12", "15%", "394ms". */
export interface FigView {
  readonly label: string;
  readonly value: string;
  readonly unit: string;
  readonly health: Health;
}

/** "399ms" to "399" and "ms", so the unit can ride smaller than the number. */
function split(text: string): { value: string; unit: string } {
  const m = /^([<\d.,]+)(.*)$/.exec(text);
  return m ? { value: m[1] ?? text, unit: m[2] ?? '' } : { value: text, unit: '' };
}

/**
 * A step's figures, read from one snapshot. A figure with nothing behind it
 * (a part that is gone, a p99 before any request finished) is left out,
 * never shown as a guess.
 */
export function figViews(
  figs: readonly Fig[],
  topology: Topology,
  snapshot: SimSnapshot,
): FigView[] {
  const readings = new Readings(topology, snapshot);
  const out: FigView[] = [];
  for (const f of figs) {
    const v = probeValue(f.probe, topology, snapshot, readings);
    if (v === null) continue;
    const p = f.probe;
    switch (p.of) {
      case 'load':
        // As the slider's own readout spells it: "1.7k", not "1742".
        out.push({
          label: f.label,
          value: formatRateBare(v),
          unit: '/s',
          health: 'ok',
        });
        break;
      case 'failing':
        out.push({ label: f.label, ...split(formatPct(v)), health: healthOfErr(v) });
        break;
      case 'p99':
        if (v === 0 && snapshot.system.goodputRps === 0) break;
        out.push({ label: f.label, ...split(formatMs(v)), health: healthOfLatency(v) });
        break;
      case 'hits':
        // A high hit rate is the good end, so it never reads as strain.
        out.push({ label: f.label, ...split(formatPct(v)), health: 'ok' });
        break;
      case 'busy':
      case 'shardAverage':
      case 'hottestShard':
      case 'coolestShard':
        out.push({ label: f.label, ...split(formatPct(v)), health: healthOfLoad(v) });
        break;
      case 'turnedAway':
      case 'expired':
        out.push({
          label: f.label,
          value: formatRateBare(v),
          unit: '/s',
          health: v >= MIN_RATE ? 'danger' : 'ok',
        });
        break;
      case 'refused':
      case 'served':
      case 'arriving':
      case 'delivered':
      case 'redelivering':
      case 'deadRate':
      case 'highKept':
      case 'highRefused':
      case 'lowRefused':
      case 'output':
      case 'goodput':
        out.push({
          label: f.label,
          value: formatRateBare(v),
          unit: '/s',
          health: 'ok',
        });
        break;
      case 'breakerOpen':
        out.push({
          label: f.label,
          value: v === 1 ? 'Open' : 'Closed',
          unit: '',
          health: v === 1 ? 'warn' : 'ok',
        });
        break;
      case 'fault':
        out.push({
          label: f.label,
          value: v === 1 ? 'Down' : 'Up',
          unit: '',
          health: v === 1 ? 'danger' : 'ok',
        });
        break;
      case 'setting':
        out.push(
          SHARE_FIELDS.has(p.field)
            ? { label: f.label, ...split(formatPct(v)), health: 'ok' }
            : { label: f.label, value: `${v}`, unit: '', health: 'ok' },
        );
        break;
      default:
        out.push({
          label: f.label,
          value: formatCount(Math.round(v)),
          unit: '',
          health: 'ok',
        });
        break;
    }
  }
  return out;
}
