import type { Engine } from '../../sim/engine';
import { checkLostAckedWrites } from '../../sim/oplog';

/* ------------------------------------------------------------------ *
 * Writes the client was told were saved that were lost, read from the
 * engine's operation log. The host starts the log and hands `lostAckedAt`
 * to `setLostAckedReader` in exampleTask.ts.
 *
 * Counted over writes sent in the trailing `LOST_WINDOW_MS`, up to now. A
 * write still waiting to reach disk is pending, not lost, so no settle time
 * is needed. The window is wider than the double charge one because a crash
 * lands once and its losses should stay on the canvas long enough to read;
 * it is still finite, so a fix that holds clears the count.
 * ------------------------------------------------------------------ */

export const LOST_WINDOW_MS = 15_000;

/** What the window holds: how many were lost, and where the latest one was lost. */
export interface LostWrites {
  readonly count: number;
  /** The store that lost the most recent one, or null when none were. */
  readonly at: string | null;
}

const cache = new WeakMap<Engine, { nowMs: number; found: LostWrites }>();

/** Lost acknowledged writes among writes sent in the trailing window, or null without a log. */
export function lostAckedFound(engine: Engine, nowMs: number): LostWrites | null {
  const log = engine.readOpLog();
  if (!log) return null;
  // The count and the mark read the same moment; the check runs once for both.
  const hit = cache.get(engine);
  if (hit && hit.nowMs === nowMs) return hit.found;
  const r = checkLostAckedWrites(log, Math.max(0, nowMs - LOST_WINDOW_MS), nowMs);
  const last = r.violations[r.violations.length - 1];
  const found: LostWrites = {
    count: r.count,
    at: last ? last.lostAt || last.nodeId : null,
  };
  cache.set(engine, { nowMs, found });
  return found;
}

/** Lost acknowledged writes among writes sent in the trailing window, or null without a log. */
export function lostAckedAt(engine: Engine, nowMs: number): number | null {
  return lostAckedFound(engine, nowMs)?.count ?? null;
}
