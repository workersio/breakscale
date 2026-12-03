import { afterEach, describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import { checkAtMostOnce, checkLostAckedWrites } from '../../sim/oplog';
import type { SimSnapshot, Topology } from '../../sim/types';
import { setDoubleChargeReader } from '../exampleTask';
import { doubleChargesAt } from './doubleCharges';
import { LEDGER_RESTARTS_MS, withLedger } from './paymentSystem.designs';
import { PAYMENT_SYSTEM as Q } from './paymentSystem';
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
 * The payment lessons, run on the real engine, at seeds 1 to 5.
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
  return engine;
}

afterEach(() => setDoubleChargeReader(null));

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

const doubles = (r: Run) => doubleChargesAt(r.engine, r.snap.system.timeMs) ?? -1;
const failing = (r: Run) => r.snap.system.errorRate;

describe('every payment step holds its lesson, at seeds 1 to 5', () => {
  it('1: a slow provider makes customers wait and some give up', () => {
    for (const seed of SEEDS) {
      // Healthy before the slowdown.
      const healthy = new Engine(designAt(Q, 0), seed);
      runFor(healthy, 4000);
      expect(healthy.snapshot().system.p99).toBeLessThan(150);
      expect(healthy.snapshot().system.errorRate).toBeLessThan(0.01);

      const r = drive(0, seed);
      expect(r.snap.system.p99).toBeGreaterThan(600);
      expect(failing(r)).toBeGreaterThan(0.03);
      expect(failing(r)).toBeLessThan(0.5);
      // Not a crash: checkout still answers most customers.
      expect(r.snap.system.goodputRps).toBeGreaterThan(80);
      if (seed === 1) console.log('[1 seed 1]', r.session.why);
    }
  });

  it('1 what-if: slower again, and almost everything fails', () => {
    for (const seed of SEEDS) {
      const r = drive(0, seed, { whatIf: true });
      expect(failing(r)).toBeGreaterThanOrEqual(0.9);
      if (seed === 1) console.log('[1 what-if seed 1]', r.session.said);
    }
  });

  it('2: a deadline cuts the wait and raises the failures', () => {
    for (const seed of SEEDS) {
      const before = drive(0, seed);
      const r = drive(1, seed);
      expect(r.snap.system.p99).toBeLessThan(before.snap.system.p99);
      expect(failing(r)).toBeGreaterThan(failing(before));
      expect(failing(r)).toBeGreaterThan(0.25);
      // No retries yet, so no charge is repeated.
      expect(doubles(r)).toBe(0);
      if (seed === 1) console.log('[2 seed 1]', r.session.why);
    }
  });

  it('2 what-if: a longer deadline lets most calls finish', () => {
    for (const seed of SEEDS) {
      const before = drive(1, seed);
      const r = drive(1, seed, { whatIf: true });
      expect(failing(r)).toBeLessThan(0.3);
      expect(failing(r)).toBeLessThan(failing(before));
      if (seed === 1) console.log('[2 what-if seed 1]', r.session.said);
    }
  });

  it('3: retrying after a timeout charges some customers twice and rescues nothing', () => {
    for (const seed of SEEDS) {
      const before = drive(1, seed);
      const r = drive(2, seed);
      expect(doubles(r)).toBeGreaterThan(50);
      // The engine's own log agrees over the whole run.
      const log = r.engine.readOpLog()!;
      expect(
        checkAtMostOnce(log, 0, r.snap.system.timeMs).count,
      ).toBeGreaterThanOrEqual(doubles(r));
      expect(failing(r)).toBeGreaterThan(failing(before));
      expect(failing(r)).toBeGreaterThan(0.5);
      if (seed === 1) console.log('[3 seed 1]', r.session.why);
    }
  });

  it('3 what-if: with no retries the repeats stop but customers still fail', () => {
    for (const seed of SEEDS) {
      const before = drive(2, seed);
      const r = drive(2, seed, { whatIf: true });
      expect(doubles(before)).toBeGreaterThan(50);
      expect(doubles(r)).toBe(0);
      expect(failing(r)).toBeGreaterThan(0.2);
      expect(failing(r)).toBeLessThan(failing(before));
      if (seed === 1) console.log('[3 what-if seed 1]', r.session.said);
    }
  });

  it('4: keys take double charges to zero and leave the failures alone', () => {
    for (const seed of SEEDS) {
      const before = drive(2, seed);
      const r = drive(3, seed);
      expect(doubles(before)).toBeGreaterThan(50);
      expect(doubles(r)).toBe(0);
      expect(Math.abs(failing(r) - failing(before))).toBeLessThan(0.25);
      expect(failing(r)).toBeGreaterThan(0.3);
      if (seed === 1) console.log('[4 seed 1]', r.session.why);
    }
  });

  it('4 what-if: without keys the double charges come back', () => {
    for (const seed of SEEDS) {
      const r = drive(3, seed, { whatIf: true });
      expect(doubles(r)).toBeGreaterThan(50);
      if (seed === 1) console.log('[4 what-if seed 1]', r.session.said);
    }
  });

  it('5: a restart loses payments the ledger confirmed, and the engine counts the same', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed);
      const lost = r.snap.nodes.ledger!.lostInLastCrash ?? 0;
      expect(lost).toBeGreaterThan(0);
      const log = r.engine.readOpLog()!;
      expect(checkLostAckedWrites(log, 0, r.snap.system.timeMs).count).toBe(lost);
      expect(r.session.why).toMatch(/^The restart lost \d+ payments/);
      if (seed === 1) console.log('[5 seed 1]', r.session.why);
    }
  });

  it('5: a ledger that writes to disk first loses nothing in the same restart', () => {
    for (const seed of SEEDS) {
      const t = applyChange(designAt(Q, 4), { kind: 'build', build: withLedger });
      const ledger = t.nodes.find((n) => n.id === 'ledger')!;
      // The default read share, not zero: a store set to no reads stalls.
      expect(ledger.config.readFraction).toBeGreaterThan(0);
      const plain: Topology = {
        ...t,
        nodes: t.nodes.map((n) =>
          n.id === 'ledger' ? { ...n, config: { ...n.config, flushEveryMs: 0 } } : n,
        ),
      };
      const e = new Engine(plain, seed);
      runFor(e, 14_000);
      expect(e.snapshot().nodes.ledger!.lostInLastCrash ?? 0).toBe(0);
    }
  });

  it('5 what-if: writing to disk first, the next restart loses nothing', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed, { whatIf: true });
      expect(r.snap.nodes.ledger!.lostInLastCrash ?? -1).toBe(0);
      expect(r.session.said).toMatch(/^Lost entries fell to 0\./);
      if (seed === 1) console.log('[5 what-if seed 1]', r.session.said);
    }
  });

  it('6: the final design restarts its ledger and loses nothing, with no double charge', () => {
    for (const seed of SEEDS) {
      const r = drive(5, seed);
      // The engine's own check over the whole run, not a readout that may be absent.
      const log = r.engine.readOpLog()!;
      expect(checkLostAckedWrites(log, 0, r.snap.system.timeMs).count).toBe(0);
      expect(r.snap.system.goodputRps).toBeGreaterThan(60);
      expect(r.session.why).toMatch(
        /^Final numbers: [\d,.]+k? payments a second finish, [\d.]+% of checkouts fail and 0 recent payments were charged twice\./,
      );
      if (seed === 1) console.log('[6 seed 1]', r.session.why);
    }
  });

  it('5: the restarts keep coming for ten minutes, so a what-if never waits long', () => {
    expect(LEDGER_RESTARTS_MS[0]).toBe(10_000);
    expect(LEDGER_RESTARTS_MS.at(-1)!).toBeGreaterThan(500_000);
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

  it('puts digits only in the question screen, as labelled quotes with links', () => {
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
