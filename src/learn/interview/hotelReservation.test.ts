import { afterEach, describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import { checkLinearizable } from '../../sim/linearizability';
import { checkAtMostOnce, checkLostAckedWrites } from '../../sim/oplog';
import type { SimSnapshot, Topology } from '../../sim/types';
import { setDoubleChargeReader, setOldReadReader } from '../exampleTask';
import { doubleChargesAt } from './doubleCharges';
import { oldReadMarks } from './learnMarks';
import { oldReadsAt, oldReadsFound } from './oldReads';
import { BOOKINGS_RESTARTS_MS, withAnswerFirstDb } from './hotelReservation.designs';
import { HOTEL_RESERVATION as Q } from './hotelReservation';
import {
  acted,
  advanceSession,
  applyChange,
  asked,
  choose,
  designAt,
  enter,
  type Session,
} from './session';

/* ------------------------------------------------------------------ *
 * The hotel reservation lessons, run on the real engine, at seeds 1 to 5.
 *
 * Driven as a student would: the design opens, the run goes on while they
 * think, the button is pressed, and the session is fed a snapshot ten times
 * a second until it ticks. What is asserted is the claim each step teaches.
 * ------------------------------------------------------------------ */

const SEEDS = [1, 2, 3, 4, 5];
const THINK_MS = 6000;
const FRAME_MS = 16;

interface Run {
  readonly session: Session;
  readonly snap: SimSnapshot;
  readonly topology: Topology;
  readonly engine: Engine;
}

function runFor(engine: Engine, ms: number): void {
  for (let t = 0; t < ms; t += FRAME_MS) engine.advance(FRAME_MS);
}

function fresh(topology: Topology, seed: number): Engine {
  const engine = new Engine(topology, seed);
  engine.startOpLog();
  setDoubleChargeReader((s) => doubleChargesAt(engine, s.system.timeMs));
  setOldReadReader((s) => oldReadsAt(engine, s.system.timeMs));
  return engine;
}

afterEach(() => {
  setDoubleChargeReader(null);
  setOldReadReader(null);
});

/** Drive step `i` to its sentence, then optionally its what-if, as a student would. */
function drive(i: number, seed: number, opts: { whatIf?: boolean } = {}): Run {
  const step = Q.steps[i]!;
  let topology = designAt(Q, i);
  let engine = fresh(topology, seed);
  let s = enter(Q, i);
  for (let at = 0; at < THINK_MS; at += 100) {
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
  const done: Run = { session: s, snap, topology, engine };
  if (!opts.whatIf) return done;

  const w = step.whatIf!;
  if (w.patch) {
    engine.updateNodeConfig(w.node, w.patch);
    topology = applyChange(topology, { kind: 'config', node: w.node, patch: w.patch });
  } else engine.recordFailure(w.node, w.fault!, w.opts);
  s = asked(s);
  waited = 0;
  while (s.phase === 'ask' && waited < 90_000) {
    runFor(engine, 100);
    waited += 100;
    snap = engine.snapshot();
    s = advanceSession(s, step, topology, snap);
  }
  expect(s.phase, `what-if ${i} seed ${seed} never ticked`).toBe('asked');
  return { session: s, snap, topology, engine };
}

/** The step's design, left alone for `ms` after the student has read: what the button is measured against. */
function untouched(i: number, seed: number, ms: number): Run {
  const topology = designAt(Q, i);
  const engine = fresh(topology, seed);
  runFor(engine, ms);
  const snap = engine.snapshot();
  return { session: enter(Q, i), snap, topology, engine };
}

const doubles = (r: Run) => doubleChargesAt(r.engine, r.snap.system.timeMs) ?? -1;
const failing = (r: Run) => r.snap.system.errorRate;
const arriving = (r: Run, id: string) => r.snap.nodes[id]!.arrivalRate;
/** The first figure in a sentence, after a phrase. */
const numberAfter = (text: string, before: RegExp): number =>
  Number(
    (text.match(new RegExp(before.source + ' ([\\d,.]+)'))?.[1] ?? 'NaN').replace(
      /,/g,
      '',
    ),
  );

describe('every hotel step holds its lesson, at seeds 1 to 5', () => {
  it('1: a rush makes the bookings queue at the database, and the website is not the limit', () => {
    for (const seed of SEEDS) {
      const quiet = new Engine(designAt(Q, 0), seed);
      runFor(quiet, 6000);
      expect(quiet.snapshot().system.errorRate).toBeLessThan(0.01);
      expect(quiet.snapshot().nodes.db!.utilization).toBeLessThan(0.3);

      const r = drive(0, seed);
      expect(r.snap.nodes.db!.utilization).toBeGreaterThan(0.9);
      expect(r.snap.nodes.site!.utilization).toBeLessThan(0.5);
      expect(failing(r)).toBeGreaterThan(0.1);
      expect(r.snap.nodes.db!.lockWaitMs ?? 0).toBeGreaterThan(0);
      expect(r.session.why).toMatch(
        /^At the peak the database was [\d.]+% busy and \d+ bookings waited/,
      );
      if (seed === 1) console.log('[1 seed 1]', r.session.why);
    }
  });

  it('1 what-if: four times the servers, and the database line is as long', () => {
    for (const seed of SEEDS) {
      const r = drive(0, seed, { whatIf: true });
      expect(r.snap.nodes.site!.instances ?? 1).toBe(4);
      expect(r.snap.nodes.db!.utilization).toBeGreaterThan(0.9);
      expect(failing(r)).toBeGreaterThan(0.1);
      if (seed === 1) console.log('[1 what-if seed 1]', r.session.said);
    }
  });

  it('2: looks flood the database, and a cache answers most of them', () => {
    for (const seed of SEEDS) {
      const before = untouched(1, seed, 9000);
      expect(failing(before)).toBeGreaterThan(0.2);
      expect(before.snap.nodes.db!.utilization).toBeGreaterThan(0.9);

      const r = drive(1, seed);
      expect(r.snap.nodes.cache!.hitRate).toBeGreaterThan(0.6);
      expect(failing(r)).toBeLessThan(0.02);
      expect(arriving(r, 'db')).toBeLessThan(arriving(before, 'db') * 0.5);
      expect(r.snap.nodes.db!.utilization).toBeLessThan(
        before.snap.nodes.db!.utilization,
      );
      if (seed === 1) console.log('[2 seed 1]', r.session.why);
    }
  });

  it('2 what-if: an emptied cache sends a burst back to the database', () => {
    for (const seed of SEEDS) {
      const r = drive(1, seed);
      const w = drive(1, seed, { whatIf: true });
      const steady = numberAfter(r.session.why ?? '', /database now sees/);
      const burst = numberAfter(w.session.said ?? '', /at worst/);
      expect(burst).toBeGreaterThan(steady);
      expect(w.snap.nodes.cache!.hitRate).toBeGreaterThan(0.6);
      if (seed === 1) console.log('[2 what-if seed 1]', w.session.said);
    }
  });

  it('3: retrying after a timeout books some guests twice, and heals nothing', () => {
    for (const seed of SEEDS) {
      const before = untouched(2, seed, 9000);
      // No retries yet, so nothing is repeated, though many already fail.
      expect(doubles(before)).toBe(0);
      expect(failing(before)).toBeGreaterThan(0.2);

      const r = drive(2, seed);
      expect(doubles(r)).toBeGreaterThan(50);
      // The engine's own log agrees over the whole run.
      const log = r.engine.readOpLog()!;
      expect(
        checkAtMostOnce(log, 0, r.snap.system.timeMs).count,
      ).toBeGreaterThanOrEqual(doubles(r));
      expect(failing(r)).toBeGreaterThan(0.3);
      if (seed === 1) console.log('[3 seed 1]', r.session.why);
    }
  });

  it('3 what-if: with no retries the repeats stop but guests still fail', () => {
    for (const seed of SEEDS) {
      const before = drive(2, seed);
      const r = drive(2, seed, { whatIf: true });
      expect(doubles(before)).toBeGreaterThan(50);
      expect(doubles(r)).toBe(0);
      expect(failing(r)).toBeGreaterThan(0.2);
      if (seed === 1) console.log('[3 what-if seed 1]', r.session.said);
    }
  });

  it('4: IDs take double bookings to zero and leave the failures alone', () => {
    for (const seed of SEEDS) {
      const before = drive(2, seed);
      const r = drive(3, seed);
      expect(doubles(before)).toBeGreaterThan(50);
      expect(doubles(r)).toBe(0);
      expect(Math.abs(failing(r) - failing(before))).toBeLessThan(0.3);
      expect(failing(r)).toBeGreaterThan(0.3);
      if (seed === 1) console.log('[4 seed 1]', r.session.why);
    }
  });

  it('4 what-if: without IDs the double bookings come back', () => {
    for (const seed of SEEDS) {
      const r = drive(3, seed, { whatIf: true });
      expect(doubles(r)).toBeGreaterThan(50);
      if (seed === 1) console.log('[4 what-if seed 1]', r.session.said);
    }
  });

  it('5: a restart loses bookings the database confirmed, and the engine counts the same', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed);
      const lost = r.snap.nodes.db!.lostInLastCrash ?? 0;
      expect(lost).toBeGreaterThan(0);
      const log = r.engine.readOpLog()!;
      expect(checkLostAckedWrites(log, 0, r.snap.system.timeMs).count).toBe(lost);
      expect(r.session.why).toMatch(/^The restart lost \d+ bookings/);
      if (seed === 1) console.log('[5 seed 1]', r.session.why);
    }
  });

  it('5: a database that saves first loses nothing in the same restart', () => {
    for (const seed of SEEDS) {
      const t = applyChange(designAt(Q, 4), {
        kind: 'build',
        build: withAnswerFirstDb,
      });
      const db = t.nodes.find((n) => n.id === 'db')!;
      // The default read share, not zero: a store set to no reads stalls.
      expect(db.config.readFraction).toBeGreaterThan(0);
      expect(db.config.flushEveryMs).toBeGreaterThan(0);
      const plain: Topology = {
        ...t,
        nodes: t.nodes.map((n) =>
          n.id === 'db' ? { ...n, config: { ...n.config, flushEveryMs: 0 } } : n,
        ),
      };
      const e = new Engine(plain, seed);
      runFor(e, 14_000);
      expect(e.snapshot().nodes.db!.lostInLastCrash ?? 0).toBe(0);
    }
  });

  it('5 what-if: saving first, the next restart loses nothing', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed, { whatIf: true });
      expect(r.snap.nodes.db!.lostInLastCrash ?? -1).toBe(0);
      expect(r.session.said).toMatch(/^Saving first, the next restart lost 0 /);
      if (seed === 1) console.log('[5 what-if seed 1]', r.session.said);
    }
  });

  it('6: a second guest reads a room as free after it was booked, and the canvas marks the store', () => {
    for (const seed of SEEDS) {
      const before = untouched(5, seed, 9000);
      // Before the second guest, the guess is still being made: no mark yet.
      expect(
        oldReadMarks(
          Q.steps[5]!,
          'predict',
          oldReadsFound(before.engine, before.snap.system.timeMs),
        ),
      ).toBeUndefined();

      const r = drive(5, seed);
      const found = oldReadsFound(r.engine, r.snap.system.timeMs)!;
      expect(found.count).toBeGreaterThanOrEqual(10);
      expect(found.latest?.nodeId).toBe('db');
      // Same count as the whole-run judge reads from the same log.
      const log = r.engine.readOpLog()!;
      expect(
        checkLinearizable(log, 0, r.snap.system.timeMs).count,
      ).toBeGreaterThanOrEqual(found.count);
      // The stale probe agrees that copies were behind.
      expect(r.snap.nodes.db!.staleReadRate ?? 0).toBeGreaterThan(0);
      const marks = oldReadMarks(Q.steps[5]!, 'why', found)!;
      expect(marks.get('db')).toMatch(/^Old read: k\d+$/);
      expect(numberAfter(`x ${r.session.why}`, /x/)).toBe(found.count);
      expect(r.session.why).toMatch(/^\d+ recent lookups showed an old answer/);
      if (seed === 1) console.log('[6 seed 1]', r.session.why, marks.get('db'));
    }
  });

  it('6 what-if: reading from the primary takes old lookups to zero', () => {
    for (const seed of SEEDS) {
      const before = drive(5, seed);
      const r = drive(5, seed, { whatIf: true });
      expect(oldReadsAt(before.engine, before.snap.system.timeMs)).toBeGreaterThan(0);
      expect(oldReadsAt(r.engine, r.snap.system.timeMs)).toBe(0);
      expect(r.session.said).toMatch(/^0 old lookups now\./);
      if (seed === 1) console.log('[6 what-if seed 1]', r.session.said);
    }
  });

  it('7: the wrap-up is the design from before the race, with its restarts back', () => {
    const without = {
      ...Q,
      steps: Q.steps.filter((x) => x.id !== 'race'),
    };
    const a = designAt(Q, Q.steps.length - 1);
    const b = designAt(without, without.steps.length - 1);
    expect(a.nodes.map((n) => [n.id, n.kind, n.label, n.config])).toEqual(
      b.nodes.map((n) => [n.id, n.kind, n.label, n.config]),
    );
    expect(a.edges).toEqual(b.edges);
    expect(a.faults).toEqual(b.faults);
  });

  it('7: the final design restarts its database and loses nothing, with no double booking', () => {
    for (const seed of SEEDS) {
      const r = drive(6, seed);
      const log = r.engine.readOpLog()!;
      expect(checkLostAckedWrites(log, 0, r.snap.system.timeMs).count).toBe(0);
      expect(r.snap.system.goodputRps).toBeGreaterThan(60);
      expect(r.session.why).toMatch(
        /^[\d,.]+k? requests a second finish, [\d.]+% of guests fail, 0 booked twice\./,
      );
      if (seed === 1) console.log('[7 seed 1]', r.session.why);
    }
  });

  it('5: the restarts keep coming for ten minutes, so a what-if never waits long', () => {
    expect(BOOKINGS_RESTARTS_MS[0]).toBe(2500);
    expect(BOOKINGS_RESTARTS_MS.at(-1)!).toBeGreaterThan(500_000);
  });
});

describe('the copy', () => {
  // "99 in 100" names the percentile; it is a label, not a result.
  const bare = (t: string) => t.replace(/\{\w+\}/g, '').replace(/99 in 100/g, '');

  it('writes no result by hand and uses no em dashes', () => {
    for (const s of Q.steps) {
      expect(bare(s.why)).not.toMatch(/\d/);
      if (s.whatIf) expect(bare(s.whatIf.say)).not.toMatch(/\d/);
      expect(s.banner).not.toMatch(/\d/);
      expect(s.whatIf?.label ?? '').not.toMatch(/\d/);
    }
    expect(JSON.stringify(Q)).not.toMatch(/—|–/);
  });

  it('labels every quoted size as a source assumption, with a link', () => {
    for (const q of Q.intro!.quoted) {
      expect(q.by).toMatch(/ assumes$/);
      expect(q.ref.href).toMatch(/^https:\/\//);
    }
  });

  it('links only to https pages, six limits and three to five readings in the wrap-up', () => {
    const w = Q.steps[Q.steps.length - 1]!.wrapUp!;
    expect(w.cannotShow).toHaveLength(6);
    expect(w.reading.length).toBeGreaterThanOrEqual(3);
    expect(w.reading.length).toBeLessThanOrEqual(5);
    for (const h of [
      ...w.cannotShow.map((c) => c.ref.href),
      ...w.reading.map((r) => r.ref.href),
      Q.intro!.how.by.href,
      Q.intro!.framing.ref.href,
    ])
      expect(h).toMatch(/^https:\/\//);
  });

  it('says plainly that two guests racing for the last room is not shown', () => {
    const w = Q.steps[Q.steps.length - 1]!.wrapUp!;
    expect(w.cannotShow[0]!.say).toMatch(/last room/);
    expect(w.cannotShow[0]!.say).toMatch(/not rooms/);
  });

  it('gives every step but the wrap-up an interviewer line', () => {
    for (const s of Q.steps.slice(0, -1)) {
      expect(s.interviewers?.ask.length ?? 0).toBeGreaterThan(10);
      expect(s.interviewers?.hint.length ?? 0).toBeGreaterThan(10);
    }
  });

  it('only uses holes that have a fact', () => {
    for (const s of Q.steps) {
      for (const [tpl, facts] of [
        [s.why, s.facts],
        [s.whatIf?.say ?? '', s.whatIf?.facts ?? {}],
      ] as const) {
        for (const m of tpl.matchAll(/\{(\w+)\}/g)) expect(facts).toHaveProperty(m[1]!);
      }
    }
  });

  it('puts the right choice at a valid index in every step', () => {
    for (const s of Q.steps.slice(0, -1)) {
      expect(s.predict).toBeDefined();
      expect(s.predict!.choices.length).toBeGreaterThanOrEqual(2);
      expect(s.predict!.choices.length).toBeLessThanOrEqual(3);
      expect(s.predict!.answer).toBeLessThan(s.predict!.choices.length);
    }
  });
});
