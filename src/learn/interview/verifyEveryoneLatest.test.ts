import { afterEach, describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import { checkLinearizable } from '../../sim/linearizability';
import type { SimSnapshot, Topology } from '../../sim/types';
import { setOldReadReader } from '../exampleTask';
import { oldReadMarks } from './learnMarks';
import { oldReadsAt, oldReadsFound } from './oldReads';
import { namesOf, proveLine, runProve } from './prove';
import {
  acted,
  advanceSession,
  applyChange,
  choose,
  designAt,
  enter,
  type Session,
} from './session';
import { VERIFY_EVERYONE_LATEST as Q } from './verifyEveryoneLatest';

/* ------------------------------------------------------------------ *
 * "Everyone sees the latest", run on the real engine at seeds 1 to 5.
 *
 * Driven as a student would: the design opens, the run goes on while they
 * think, the button is pressed, and the session is fed a snapshot ten times
 * a second until it ticks. What is asserted is the claim each step teaches.
 * ------------------------------------------------------------------ */

const SEEDS = [1, 2, 3, 4, 5];
const THINKS = [3500, 6000];
const FRAME_MS = 16;
const MAX_WAIT_MS = 8000;
const [ONE, RACE, PRIMARY, PROVE] = Q.steps;

interface Run {
  readonly session: Session;
  readonly snap: SimSnapshot;
  readonly topology: Topology;
  readonly engine: Engine;
  /** Simulated ms from the button (or the step opening) to the sentence. */
  readonly waited: number;
}

function runFor(engine: Engine, ms: number): void {
  for (let t = 0; t < ms; t += FRAME_MS) engine.advance(FRAME_MS);
}

function fresh(topology: Topology, seed: number): Engine {
  const engine = new Engine(topology, seed);
  setOldReadReader((s) => {
    if (engine.readOpLog() === null) engine.startOpLog();
    return oldReadsAt(engine, s.system.timeMs);
  });
  return engine;
}

afterEach(() => setOldReadReader(null));

/** Drive step `i` to its sentence, as a student would. */
function drive(i: number, seed: number, think = 6000, prev?: Session): Run {
  const step = Q.steps[i]!;
  let topology = designAt(Q, i);
  let engine = fresh(topology, seed);
  let s = enter(Q, i, prev);
  for (let at = 0; at < (step.act ? think : 0); at += 100) {
    runFor(engine, 100);
    s = advanceSession(s, step, topology, engine.snapshot());
  }
  if (s.phase === 'predict') s = choose(s, step.predict!.answer);
  if (step.act) {
    const c = step.act.change;
    topology = applyChange(topology, c);
    if (c.kind === 'config') engine.updateNodeConfig(c.node, c.patch);
    else engine = fresh(topology, seed);
    s = acted(s);
  }
  let snap = engine.snapshot();
  let waited = 0;
  while (s.phase === 'watch' && waited < 90_000) {
    runFor(engine, 100);
    waited += 100;
    snap = engine.snapshot();
    s = advanceSession(s, step, topology, snap);
  }
  expect(s.phase, `step ${i} seed ${seed} never ticked`).toBe('why');
  return { session: s, snap, topology, engine, waited };
}

const old = (r: Run) => oldReadsAt(r.engine, r.snap.system.timeMs) ?? -1;

describe('every step holds its lesson, at seeds 1 to 5', { timeout: 120_000 }, () => {
  it('1: with one database every read is the latest, and the canvas has no mark', () => {
    for (const seed of SEEDS) {
      const r = drive(0, seed);
      expect(old(r)).toBe(0);
      expect(r.snap.system.goodputRps).toBeGreaterThan(60);
      expect(r.snap.system.errorRate).toBeLessThan(0.01);
      const found = oldReadsFound(r.engine, r.snap.system.timeMs);
      expect(oldReadMarks(ONE!, 'why', found)).toBeUndefined();
      // The engine's whole-run judge agrees: nothing was old.
      expect(
        checkLinearizable(r.engine.readOpLog()!, 0, r.snap.system.timeMs).count,
      ).toBe(0);
      expect(r.session.why).toMatch(
        /^[\d,.]+k? requests a second finish, and 0 reads came back old\.$/,
      );
      expect(r.waited).toBeLessThanOrEqual(MAX_WAIT_MS);
      if (seed === 1) console.log('[1 seed 1]', r.waited, r.session.why);
    }
  });

  it('2: copies behind the database show a guest an old value, and the store is marked before the sentence', () => {
    for (const seed of SEEDS) {
      for (const think of THINKS) {
        const r = drive(1, seed, think);
        const found = oldReadsFound(r.engine, r.snap.system.timeMs)!;
        expect(found.count).toBeGreaterThanOrEqual(10);
        expect(found.latest?.nodeId).toBe('db');
        expect(r.snap.system.errorRate).toBeLessThan(0.01);
        expect(r.snap.nodes.db!.staleReadRate ?? 0).toBeGreaterThan(0);
        // The same count as the whole-run judge reads from the same log.
        expect(
          checkLinearizable(r.engine.readOpLog()!, 0, r.snap.system.timeMs).count,
        ).toBeGreaterThanOrEqual(found.count);
        // The mark is on the canvas while the step watches, before the sentence.
        expect(oldReadMarks(RACE!, 'watch', found)!.get('db')).toMatch(
          /^Old read: \d+$/,
        );
        expect(oldReadMarks(RACE!, 'predict', found)).toBeUndefined();
        expect(oldReadMarks(RACE!, 'do', found)).toBeUndefined();
        expect(r.session.why).toMatch(
          /^At the peak, \d+ recent reads showed a value older than a change already confirmed\./,
        );
        expect(r.waited).toBeLessThanOrEqual(MAX_WAIT_MS);
        if (seed === 1 && think === 6000)
          console.log('[2 seed 1]', r.waited, r.session.why);
      }
    }
  });

  it('3: reading from the primary takes old reads to zero, and the mark clears', () => {
    for (const seed of SEEDS) {
      for (const think of THINKS) {
        const before = drive(1, seed);
        expect(old(before)).toBeGreaterThan(0);
        // Pressed at once, as a quick student would: the figure shown in step 2 is still the "from".
        const r = drive(2, seed, think, before.session);
        expect(old(r)).toBe(0);
        expect(r.snap.system.errorRate).toBeLessThan(0.01);
        const found = oldReadsFound(r.engine, r.snap.system.timeMs);
        expect(oldReadMarks(PRIMARY!, 'why', found)).toBeUndefined();
        expect(
          checkLinearizable(
            r.engine.readOpLog()!,
            r.snap.system.timeMs - 4000,
            r.snap.system.timeMs,
          ).count,
        ).toBe(0);
        const shown = before.session.peaks.oldReads!;
        expect(shown).toBeGreaterThan(0);
        // The "from" is never lower than the figure step 2 showed, and never 0.
        const from = Number(
          /down from ([\d,]+)\./.exec(r.session.why ?? '')?.[1]?.replace(',', ''),
        );
        expect(from).toBeGreaterThanOrEqual(shown);
        // Starting the step again keeps it.
        expect(enter(Q, 2, r.session).lead.oldBefore).toBe(shown);
        expect(enter(Q, 2, before.session).lead.oldBefore).toBe(shown);
        expect(r.waited).toBeLessThanOrEqual(MAX_WAIT_MS);
        if (seed === 1 && think === 6000)
          console.log('[3 seed 1]', r.waited, r.session.why);
      }
    }
  });

  it('3: the fix costs the primary work, since it also answers the reads that were behind', () => {
    for (const seed of SEEDS) {
      const before = drive(1, seed);
      const after = drive(2, seed);
      // The primary takes more of the reads once it must serve the behind ones.
      expect(after.snap.nodes.db!.primaryReadShare ?? 0).toBeGreaterThan(0);
      expect(before.snap.nodes.db!.primaryReadShare ?? 0).toBe(0);
    }
  });
});

describe('pace', { timeout: 120_000 }, () => {
  it('every step ticks within 8 s of simulated time, at seeds 1 to 5 and two reading speeds', () => {
    const worst: Record<string, number> = {};
    for (const i of [0, 1, 2]) {
      for (const seed of SEEDS)
        for (const think of THINKS) {
          const r = drive(i, seed, think);
          worst[Q.steps[i]!.id] = Math.max(worst[Q.steps[i]!.id] ?? 0, r.waited);
        }
    }
    console.log('[worst ms per step]', JSON.stringify(worst));
    for (const ms of Object.values(worst)) expect(ms).toBeLessThanOrEqual(MAX_WAIT_MS);
  });
});

describe('Prove it', { timeout: 120_000 }, () => {
  it('the design before the fix is broken at the first schedule, and the fixed one holds', () => {
    for (const seed of SEEDS) {
      const broken = { ...designAt(Q, 2), seed };
      const names = namesOf(broken);
      const r0 = runProve(broken, PROVE!.prove!);
      expect(r0.status, `unfixed seed ${seed}`).not.toBe('held');

      const fixed = {
        ...applyChange(designAt(Q, 2), PRIMARY!.act!.change),
        seed,
      };
      const r = runProve(fixed, PROVE!.prove!);
      expect(r.status, `fixed seed ${seed}`).toBe('held');
      const line = proveLine(r, names);
      expect(line).toMatch(/^Held across (all )?\d+ fault schedules( there are)?\.$/);
      if (seed === 1) console.log('[4 seed 1]', line, r0.status, proveLine(r0, names));
    }
  });

  it('is the prove step in the design that has the fix, with nothing else to press', () => {
    const t = designAt(Q, 3);
    expect(t.nodes.find((n) => n.id === 'db')!.config.freshReads).toBe(1);
    expect(PROVE!.act).toBeUndefined();
    expect(PROVE!.prove!.goal).toEqual({ metric: 'nonLinearizable', max: 0 });
  });
});

describe('the copy', { timeout: 120_000 }, () => {
  const bare = (t: string) => t.replace(/\{\w+\}/g, '');

  it('writes no result by hand and uses no em dashes', () => {
    for (const s of Q.steps) {
      expect(bare(s.why)).not.toMatch(/\d/);
      expect(s.banner).not.toMatch(/\d/);
    }
    expect(JSON.stringify(Q)).not.toMatch(/—|–/);
  });

  it('is in the verification course and has 3 to 5 steps', () => {
    expect(Q.course).toBe('verify');
    expect(Q.steps.length).toBeGreaterThanOrEqual(3);
    expect(Q.steps.length).toBeLessThanOrEqual(5);
  });

  it('only uses holes that have a fact', () => {
    for (const s of Q.steps)
      for (const m of s.why.matchAll(/\{(\w+)\}/g))
        expect(s.facts).toHaveProperty(m[1]!);
  });

  it('points the last step at the challenge by its name', () => {
    expect(PROVE!.banner).toMatch(/Everyone sees the latest/);
  });

  it('links only to https pages, with three to five readings', () => {
    const w = PROVE!.wrapUp!;
    expect(w.reading.length).toBeGreaterThanOrEqual(3);
    expect(w.reading.length).toBeLessThanOrEqual(5);
    for (const h of [
      ...w.cannotShow.map((c) => c.ref.href),
      ...w.reading.map((r) => r.ref.href),
    ])
      expect(h).toMatch(/^https:\/\//);
  });
});
