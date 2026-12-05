import type { SimSnapshot, Topology } from '../../sim/types';
import { probeValue } from '../exampleTask';
import type { LearnStep } from './types';

/* ------------------------------------------------------------------ *
 * What a lesson draws on the canvas, as plain functions.
 *
 * The canvas has one mark for "this part did something wrong": the ring and
 * label "Can you break it?" puts on a replay (`violationMarks`). A lesson that
 * measures double charges reuses it, on the part that charges the card.
 * ------------------------------------------------------------------ */

const DOUBLE_CHARGES = { of: 'doubleCharges' } as const;

/** Does this step measure double charges, in a sentence or a figure? */
export function measuresDoubleCharges(step: LearnStep): boolean {
  const reads = (probes: Iterable<{ readonly of?: string } | undefined>): boolean => {
    for (const p of probes) if (p?.of === 'doubleCharges') return true;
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
