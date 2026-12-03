import type { Engine } from '../../sim/engine';
import { checkAtMostOnce } from '../../sim/oplog';

/* ------------------------------------------------------------------ *
 * Payments charged more than once, read from the engine's operation log.
 *
 * Counted over requests a client sent between `WINDOW_MS` and `SETTLE_MS`
 * before now: old enough that their retries have all finished, recent
 * enough that a change made a few seconds ago is what is being counted.
 * The host starts the log (`engine.startOpLog()`) and hands this reader to
 * `setDoubleChargeReader` in exampleTask.ts.
 * ------------------------------------------------------------------ */

export const WINDOW_MS = 6000;
export const SETTLE_MS = 1500;

/** Calls charged more than once among requests sent in the trailing window, or null without a log. */
export function doubleChargesAt(engine: Engine, nowMs: number): number | null {
  const log = engine.readOpLog();
  if (!log) return null;
  return checkAtMostOnce(log, Math.max(0, nowMs - WINDOW_MS), nowMs - SETTLE_MS).count;
}
