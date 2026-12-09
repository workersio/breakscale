import type { Engine } from '../../sim/engine';
import { checkLinearizable } from '../../sim/linearizability';
import { SETTLE_MS, WINDOW_MS } from './doubleCharges';

/* ------------------------------------------------------------------ *
 * Reads that got an older value than one already confirmed, read from the
 * engine's operation log over the same trailing window as double charges.
 * The host starts the log and hands `oldReadsAt` to `setOldReadReader`.
 * ------------------------------------------------------------------ */

/** What the window holds: how many, and the most recent one's record and store. */
export interface OldReads {
  readonly count: number;
  readonly latest: { readonly key: number; readonly nodeId: string } | null;
}

const cache = new WeakMap<Engine, { nowMs: number; found: OldReads }>();

/** Old reads among requests sent in the trailing window, or null without a log. */
export function oldReadsFound(engine: Engine, nowMs: number): OldReads | null {
  const log = engine.readOpLog();
  if (!log) return null;
  // The count and the mark read the same moment; the check runs once for both.
  const hit = cache.get(engine);
  if (hit && hit.nowMs === nowMs) return hit.found;
  const r = checkLinearizable(log, Math.max(0, nowMs - WINDOW_MS), nowMs - SETTLE_MS);
  const last = r.violations[r.violations.length - 1];
  const found: OldReads = {
    count: r.count,
    latest: last ? { key: last.key, nodeId: last.nodeId } : null,
  };
  cache.set(engine, { nowMs, found });
  return found;
}

/** Old reads among requests sent in the trailing window, or null without a log. */
export function oldReadsAt(engine: Engine, nowMs: number): number | null {
  return oldReadsFound(engine, nowMs)?.count ?? null;
}
