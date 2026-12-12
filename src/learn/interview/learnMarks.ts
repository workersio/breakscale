import type { SimSnapshot, Topology } from '../../sim/types';
import { probeValue } from '../exampleTask';
import type { LostWrites } from './lostWrites';
import type { OldReads } from './oldReads';
import type { LearnStep } from './types';

/* ------------------------------------------------------------------ *
 * What a lesson draws on the canvas, as plain functions.
 *
 * The canvas has one mark for "this part did something wrong": the ring and
 * label "Can you break it?" puts on a replay (`violationMarks`). A lesson that
 * measures double charges reuses it, on the part that charges the card.
 * ------------------------------------------------------------------ */

const DOUBLE_CHARGES = { of: 'doubleCharges' } as const;

/** Does this step read any of these probes, in a sentence or a figure? */
function measures(step: LearnStep, ofs: readonly string[]): boolean {
  const reads = (probes: Iterable<{ readonly of?: string } | undefined>): boolean => {
    for (const p of probes) if (p?.of !== undefined && ofs.includes(p.of)) return true;
    return false;
  };
  const facts = (f: LearnStep['facts']) =>
    Object.values(f).map((x) => ('probe' in x ? x.probe : undefined));
  return (
    reads(step.figs.map((f) => f.probe)) ||
    reads(facts(step.facts)) ||
    reads(step.whatIf?.figs?.map((f) => f.probe) ?? []) ||
    reads(facts(step.whatIf?.facts ?? {}))
  );
}

/** Does this step measure double charges, in a sentence or a figure? */
export function measuresDoubleCharges(step: LearnStep): boolean {
  return measures(step, ['doubleCharges']);
}

/** Does this step show reads that trail the write, as a count of old reads or a share of stale ones? */
export function measuresOldReads(step: LearnStep): boolean {
  return measures(step, ['oldReads', 'stale']);
}

/** Does this step count saved writes that were lost, in a sentence or a figure? */
export function measuresLostWrites(step: LearnStep): boolean {
  return measures(step, ['lostAcked']);
}

/**
 * "Charged twice: 34" on the provider, while the step measures double charges
 * and some are counted. The provider is the part that takes the charge, the
 * one set `chargeable`. Nothing when none are counted, so it clears itself
 * when keys stop them, and with the step when the lesson moves on.
 */
export function doubleChargeMarks(
  step: LearnStep,
  topology: Topology,
  snapshot: SimSnapshot,
  label = 'Charged twice',
): ReadonlyMap<string, string> | undefined {
  if (!measuresDoubleCharges(step)) return undefined;
  const provider = topology.nodes.find((n) => (n.config.chargeable ?? 0) > 0);
  if (!provider) return undefined;
  const n = probeValue(DOUBLE_CHARGES, topology, snapshot);
  if (n === null || n < 1) return undefined;
  return new Map([[provider.id, `${label}: ${Math.round(n)}`]]);
}

/**
 * "Old read: 5" on the store that served the latest old read, while the
 * step shows reads trailing their writes and some are counted. Nothing before
 * the student has pressed the button, when the guess is still being made, and
 * nothing when none are counted, so it clears itself when the fix lands.
 */
export function oldReadMarks(
  step: LearnStep,
  phase: string,
  found: OldReads | null,
): ReadonlyMap<string, string> | undefined {
  if (!measuresOldReads(step) || phase === 'predict' || phase === 'do')
    return undefined;
  if (!found || found.count < 1 || !found.latest) return undefined;
  return new Map([[found.latest.nodeId, `Old read: ${Math.round(found.count)}`]]);
}

/**
 * "Lost: 12" on the store that lost the latest saved write, while the step
 * counts lost writes and some are counted. Nothing before the student has
 * pressed the button, when the guess is still being made, and nothing when
 * none are counted, so it clears itself when the fix lands.
 */
export function lostWriteMarks(
  step: LearnStep,
  phase: string,
  found: LostWrites | null,
  topology: Topology,
): ReadonlyMap<string, string> | undefined {
  if (!measuresLostWrites(step) || phase === 'predict' || phase === 'do')
    return undefined;
  if (!found || found.count < 1 || found.at === null) return undefined;
  const at = found.at;
  if (!topology.nodes.some((n) => n.id === at)) return undefined;
  return new Map([[at, `Lost: ${Math.round(found.count)}`]]);
}
