import { afterEach, describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import { checkAtMostOnce } from '../../sim/oplog';
import type { SimSnapshot, Topology } from '../../sim/types';
import { setDoubleChargeReader } from '../exampleTask';
import { doubleChargesAt } from './doubleCharges';
import { MESSAGE_QUEUE as Q } from './messageQueue';
import {
  LANES,
  MANY_READERS,
  MORE_LANES,
  QUEUE_LIMIT,
  REPEAT_RATE,
  SHORT_RETENTION,
  SLOW_BILLING_MS,
  startDesign,
  withLog,
  withMoreLanes,
  withOrders,
  withQueue,
  withRepeats,
  withShortRetention,
} from './messageQueue.designs';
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
 * The message queue lessons, run on the real engine, at seeds 1 to 5.
 *
 * Driven as a student would: the design opens, the run goes on while they
 * think, the button is pressed, and the session is fed a snapshot ten times
 * a second until it ticks. What is asserted is the claim each step teaches,
 * not a number copied from one run.
 * ------------------------------------------------------------------ */

const SEEDS = [1, 2, 3, 4, 5];
const THINK_MS = 4500;
const FRAME_MS = 16;
/** The pace rule: a step or what-if must tick within this much simulated time. */
const MAX_WAIT_MS = 8000;

interface Run {
  readonly session: Session;
  readonly snap: SimSnapshot;
  readonly topology: Topology;
  readonly engine: Engine;
  /** Simulated ms from the button to the step's sentence. */
  readonly tookMs: number;
  /** Simulated ms from the what-if button to its sentence, when one was run. */
  readonly whatIfMs: number;
  /** The most any reader group was behind while the step was watched. */
  readonly lagPeak: number;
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

const lagOf = (snap: SimSnapshot, group = 0): number =>
  snap.nodes.broker?.consumerLagByGroup?.[group] ?? 0;

/** Drive step `i` to its sentence, then optionally its what-if, as a student would. */
function drive(
  i: number,
  seed: number,
  opts: { whatIf?: boolean; read?: number } = {},
): Run {
  const step = Q.steps[i]!;
  let topology = designAt(Q, i);
  let engine = fresh(topology, seed);
  let s = enter(Q, i);
  for (let at = 0; at < THINK_MS; at += 100) {
    runFor(engine, 100);
    s = advanceSession(s, step, topology, engine.snapshot());
  }
  if (s.phase === 'predict') s = choose(s, step.predict!.answer);
  const c = step.act!.change;
  topology = applyChange(topology, c);
  if (c.kind === 'config') engine.updateNodeConfig(c.node, c.patch);
  else engine = fresh(topology, seed);
  s = acted(s);
  let snap = engine.snapshot();
  let waited = 0;
  let lagPeak = 0;
  while (s.phase === 'watch' && waited < 90_000) {
    runFor(engine, 100);
    waited += 100;
    snap = engine.snapshot();
    lagPeak = Math.max(lagPeak, lagOf(snap));
    s = advanceSession(s, step, topology, snap);
  }
  expect(s.phase, `step ${i + 1} seed ${seed} never ticked`).toBe('why');
  const tookMs = waited;
  if (!opts.whatIf) {
    return { session: s, snap, topology, engine, tookMs, whatIfMs: 0, lagPeak };
  }

  runFor(engine, opts.read ?? 0);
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
  expect(s.phase, `what-if ${i + 1} seed ${seed} never ticked`).toBe('asked');
  return { session: s, snap, topology, engine, tookMs, whatIfMs: waited, lagPeak };
}

/** A design run for `ms`, the snapshot at the end. */
function settle(
  topology: Topology,
  seed: number,
  ms: number,
): { engine: Engine; snap: SimSnapshot } {
  const engine = fresh(topology, seed);
  runFor(engine, ms);
  return { engine, snap: engine.snapshot() };
}

/** Messages a reader finished a second, averaged over `[from, to)` of a run. */
function finishedPerSecond(
  topology: Topology,
  seed: number,
  node: string,
  fromMs: number,
  toMs: number,
): number {
  const engine = new Engine(topology, seed);
  runFor(engine, fromMs);
  const a = engine.snapshot().nodes[node]!.totalCompleted;
  runFor(engine, toMs - fromMs);
  const b = engine.snapshot().nodes[node]!.totalCompleted;
  return ((b - a) * 1000) / (toMs - fromMs);
}

/** A design with one setting changed on one part. */
function patched(
  t: Topology,
  id: string,
  patch: Record<string, number | string>,
): Topology {
  return applyChange(t, { kind: 'config', node: id, patch });
}

/** The log with its senders too fast for any reader group to keep up. */
const overloaded = (t: Topology): Topology => patched(t, 'client', { rps: 400 });

const logDesign = (): Topology => withLog(withQueue(startDesign()));

describe('every message queue step holds its lesson, at seeds 1 to 5', () => {
  it('1: without a queue a burst hurts senders, and with one the line grows then drains', () => {
    for (const seed of SEEDS) {
      // The start design: a burst goes straight to a store that cannot keep up.
      const before = new Engine(startDesign(), seed);
      let worst = 0;
      for (let t = 0; t < 12_000; t += 100) {
        runFor(before, 100);
        worst = Math.max(worst, before.snapshot().system.errorRate);
      }
      expect(worst, `seed ${seed}`).toBeGreaterThan(0.1);

      const r = drive(0, seed);
      expect(r.snap.nodes.queue!.queued).toBeLessThan(5);
      // Senders are answered at once: nobody failed and nobody waited on the store.
      expect(r.snap.system.errorRate).toBe(0);
      expect(r.snap.system.p99).toBeLessThan(100);
      const m = /^The line peaked at (\d+) of (\d+) jobs, then drained to (\d+)\./.exec(
        r.session.why ?? '',
      );
      expect(m, r.session.why ?? '').not.toBeNull();
      // A real pile-up that fits in the line.
      expect(Number(m![1])).toBeGreaterThan(40);
      expect(Number(m![1])).toBeLessThan(Number(m![2]));
      expect(Number(m![2])).toBe(QUEUE_LIMIT);
      expect(Number(m![3])).toBeLessThan(5);
      expect(r.session.why).toMatch(/0 a second were turned away at worst\.$/);
      if (seed === 1) console.log('[1 seed 1]', r.session.why);
    }
  });

  it('1 what-if: a paused worker fills the line and some jobs are turned away', () => {
    for (const seed of SEEDS) {
      for (const read of [0, 2300]) {
        const r = drive(0, seed, { whatIf: true, read });
        const m =
          /reached (\d+) at worst, and (\d+) jobs a second were turned away/.exec(
            r.session.said ?? '',
          );
        expect(m, r.session.said ?? '').not.toBeNull();
        expect(Number(m![1])).toBe(QUEUE_LIMIT);
        expect(Number(m![2])).toBeGreaterThan(0);
        if (seed === 1 && read === 0) console.log('[1 what-if seed 1]', r.session.said);
      }
    }
  });

  it('2: two reader groups read the same log, and the slow one does not hold up the other', () => {
    for (const seed of SEEDS) {
      const r = drive(1, seed);
      const lagSlow = lagOf(r.snap, 0);
      const lagFast = lagOf(r.snap, 1);
      expect(lagSlow).toBeGreaterThanOrEqual(150);
      expect(lagFast).toBeLessThan(25);
      expect(r.snap.system.errorRate).toBe(0);
      // Both groups got every message: what each finished plus what it still owes is what was sent.
      const sent = r.snap.nodes.broker!.totalCompleted;
      const slow = r.snap.nodes.billing!.totalCompleted + lagSlow;
      const quick = r.snap.nodes.alerts!.totalCompleted + lagFast;
      expect(slow).toBeGreaterThan(sent * 0.9);
      expect(quick).toBeGreaterThan(sent * 0.9);
      expect(r.session.why).toMatch(
        /^The billing reader trailed by \d+ messages\. The alerts reader trailed by \d+\. Senders saw 0% errors\.$/,
      );
      if (seed === 1) console.log('[2 seed 1]', r.session.why);
    }
  });

  it('2 what-if: a slowed reader falls behind and the other group carries on', () => {
    for (const seed of SEEDS) {
      const r = drive(1, seed, { whatIf: true });
      expect(lagOf(r.snap, 1)).toBeGreaterThanOrEqual(100);
      expect(r.snap.nodes.billing!.throughput).toBeGreaterThan(30);
      expect(r.snap.system.errorRate).toBe(0);
      expect(r.session.said).toMatch(
        /^With alerts slowed, it fell \d+ behind\. Billing still finished \d+ a second, and senders saw 0% errors\.$/,
      );
      if (seed === 1) console.log('[2 what-if seed 1]', r.session.said);
    }
  });

  it('3: readers help only up to the lanes, so more readers change nothing', () => {
    for (const seed of SEEDS) {
      const d = designAt(Q, 2);
      const one = finishedPerSecond(
        patched(d, 'billing', { instances: 1 }),
        seed,
        'billing',
        3000,
        9000,
      );
      const two = finishedPerSecond(
        patched(d, 'billing', { instances: LANES }),
        seed,
        'billing',
        3000,
        9000,
      );
      const many = finishedPerSecond(
        patched(d, 'billing', { instances: MANY_READERS }),
        seed,
        'billing',
        3000,
        9000,
      );
      // Up to the lanes, a reader adds a lane's worth of speed.
      expect(one, `seed ${seed}`).toBeLessThan(two * 0.7);
      // Past the lanes, nothing: four times the readers, the same speed.
      expect(Math.abs(many - two) / two, `seed ${seed}`).toBeLessThan(0.12);

      const r = drive(2, seed);
      const m =
        /^(\d+) readers on (\d+) lanes finished (\d+) a second at most, against (\d+) before\. Lag kept growing and is now (\d+)\./.exec(
          r.session.why ?? '',
        );
      expect(m, r.session.why ?? '').not.toBeNull();
      expect(Number(m![1])).toBe(MANY_READERS);
      expect(Number(m![2])).toBe(LANES);
      const after = Number(m![3]);
      const earlier = Number(m![4]);
      expect(Math.abs(after - earlier) / earlier).toBeLessThan(0.2);
      // And the lag really does keep growing, at about the same speed as before.
      const lagThen = lagOf(r.snap);
      runFor(r.engine, 3000);
      expect(lagOf(r.engine.snapshot())).toBeGreaterThan(lagThen + 100);
      if (seed === 1) console.log('[3 seed 1]', r.session.why);
    }
  });

  it('3 what-if: doubling the readers again still changes nothing', () => {
    for (const seed of SEEDS) {
      const r = drive(2, seed, { whatIf: true });
      const m =
        /^At (\d+) readers the group still finished (\d+) a second, and lag was (\d+)\.$/.exec(
          r.session.said ?? '',
        );
      expect(m, r.session.said ?? '').not.toBeNull();
      expect(Number(m![1])).toBe(MANY_READERS * 2);
      const ceiling = (LANES * 1000) / 40;
      expect(Number(m![2])).toBeGreaterThan(ceiling * 0.8);
      expect(Number(m![2])).toBeLessThan(ceiling * 1.2);
      if (seed === 1) console.log('[3 what-if seed 1]', r.session.said);
    }
  });

  it('4: a group finishes at most lanes x 1000 / its reader time, so lanes scale it', () => {
    for (const seed of SEEDS) {
      const base = overloaded(designAt(Q, 2));
      const wide = overloaded(
        applyChange(designAt(Q, 3), { kind: 'build', build: withMoreLanes }),
      );
      const few = finishedPerSecond(
        patched(base, 'billing', { instances: MANY_READERS }),
        seed,
        'billing',
        3000,
        9000,
      );
      const lots = finishedPerSecond(
        patched(wide, 'billing', { instances: MANY_READERS }),
        seed,
        'billing',
        3000,
        9000,
      );
      const readerMs = 40;
      expect(few, `seed ${seed}`).toBeGreaterThan(((LANES * 1000) / readerMs) * 0.85);
      expect(few).toBeLessThan(((LANES * 1000) / readerMs) * 1.1);
      expect(lots).toBeGreaterThan(((MORE_LANES * 1000) / readerMs) * 0.85);
      expect(lots).toBeLessThan(((MORE_LANES * 1000) / readerMs) * 1.1);
      // About four times, as the lanes grew four times.
      expect(lots / few).toBeGreaterThan(3.2);
      expect(lots / few).toBeLessThan(4.8);
    }
  });

  it('4: with the lanes to match the readers, the group keeps up and the lag stays small', () => {
    for (const seed of SEEDS) {
      const r = drive(3, seed);
      expect(r.lagPeak, `seed ${seed}`).toBeLessThan(100);
      const m =
        /^With (\d+) lanes and (\d+) readers the group kept up\. It finished (\d+) a second at most, against (\d+) before, and lag stayed near (\d+)\.$/.exec(
          r.session.why ?? '',
        );
      expect(m, r.session.why ?? '').not.toBeNull();
      expect(Number(m![1])).toBe(MORE_LANES);
      expect(Number(m![2])).toBe(MANY_READERS);
      // It did more than the two lanes could, and it caught up with what was sent.
      expect(Number(m![3])).toBeGreaterThan(Number(m![4]) * 1.5);
      expect(Number(m![5])).toBeLessThan(100);
      if (seed === 1) console.log('[4 seed 1]', r.session.why);
    }
  });

  it('4 what-if: one hot key keeps its lane busy, so lag climbs where even keys would not', () => {
    for (const seed of SEEDS) {
      const r = drive(3, seed, { whatIf: true });
      const m = /finished (\d+) a second and lag climbed to (\d+)\.$/.exec(
        r.session.said ?? '',
      );
      expect(m, r.session.said ?? '').not.toBeNull();
      expect(Number(m![2])).toBeGreaterThanOrEqual(150);
      // The same design with even keys, run as long, stays caught up.
      const even = applyChange(designAt(Q, 3), { kind: 'build', build: withMoreLanes });
      const control = settle(even, seed, r.snap.system.timeMs);
      expect(lagOf(control.snap)).toBeLessThan(100);
      // One lane carries most keys, so the group is held under what the senders send.
      expect(Number(m![1])).toBeLessThan(100);
      if (seed === 1) console.log('[4 what-if seed 1]', r.session.said);
    }
  });

  it('5: a slow reader on a short log loses the oldest messages, a long log keeps them', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed);
      const m =
        /^The log keeps only (\d+) messages\. Lag reached (\d+), and at worst (\d+) a second aged out before the reader saw them\.$/.exec(
          r.session.why ?? '',
        );
      expect(m, r.session.why ?? '').not.toBeNull();
      expect(Number(m![1])).toBe(SHORT_RETENTION);
      // The lag met the limit, and messages aged out.
      expect(Number(m![2])).toBeGreaterThanOrEqual(SHORT_RETENTION * 0.9);
      expect(Number(m![3])).toBeGreaterThanOrEqual(10);
      // The reader that kept up lost nothing.
      expect(lagOf(r.snap, 1)).toBeLessThan(25);

      // Before the slowdown nothing aged out; with a big log it does not even after.
      const quiet = settle(designAt(Q, 4), seed, 8000);
      expect(quiet.snap.nodes.broker!.retentionDropRate ?? 0).toBe(0);
      const roomy = patched(designAt(Q, 4), 'broker', { queueLimit: 20000 });
      const slowed = patched(roomy, 'billing', { serviceMs: SLOW_BILLING_MS });
      const late = settle(slowed, seed, 4000);
      expect(late.snap.nodes.broker!.retentionDropRate ?? 0).toBe(0);
      expect(lagOf(late.snap)).toBeGreaterThan(100);
      if (seed === 1) console.log('[5 seed 1]', r.session.why);
    }
  });

  it('5: a bigger log delays the first loss but does not stop it', () => {
    for (const seed of SEEDS) {
      const firstLoss = (limit: number): number => {
        const t = patched(
          patched(withShortRetention(designAt(Q, 4)), 'broker', { queueLimit: limit }),
          'billing',
          { serviceMs: SLOW_BILLING_MS },
        );
        const e = new Engine(t, seed);
        for (let at = 0; at < 20_000; at += 100) {
          runFor(e, 100);
          if ((e.snapshot().nodes.broker!.retentionDropRate ?? 0) > 0) return at;
        }
        return Infinity;
      };
      const small = firstLoss(SHORT_RETENTION);
      const big = firstLoss(SHORT_RETENTION * 2);
      expect(small, `seed ${seed}`).toBeLessThan(10_000);
      expect(big).toBeGreaterThan(small + 1000);
      expect(big).toBeLessThan(20_000);
    }
  });

  it('5 what-if: doubling the retention buys time, then the loss comes back', () => {
    for (const seed of SEEDS) {
      const r = drive(4, seed, { whatIf: true });
      const m =
        /^More room only delayed it\. Lag is (\d+), the log keeps (\d+), and (\d+) a second age out again\./.exec(
          r.session.said ?? '',
        );
      expect(m, r.session.said ?? '').not.toBeNull();
      expect(Number(m![2])).toBe(SHORT_RETENTION * 2);
      expect(Number(m![3])).toBeGreaterThanOrEqual(10);
      if (seed === 1) console.log('[5 what-if seed 1]', r.session.said);
    }
  });

  it('6: a repeated message charges twice, and a queue loses nothing doing it', () => {
    for (const seed of SEEDS) {
      // Before the repeats nothing is charged twice.
      const calm = settle(designAt(Q, 5), seed, 8000);
      expect(doubleChargesAt(calm.engine, calm.snap.system.timeMs)).toBe(0);

      const r = drive(5, seed);
      const m =
        /^Nothing was lost and 0% of sends failed, yet (\d+) recent payments were charged twice\.$/.exec(
          r.session.why ?? '',
        );
      expect(m, r.session.why ?? '').not.toBeNull();
      expect(Number(m![1])).toBeGreaterThanOrEqual(20);
      expect(r.snap.nodes.queue!.shedRate).toBe(0);
      // The engine's own check agrees, and roughly the repeat rate of the sends in its window.
      const log = r.engine.readOpLog()!;
      const count = checkAtMostOnce(log, 0, r.snap.system.timeMs - 1500).count;
      expect(count).toBeGreaterThan(0);
      const sent = r.snap.nodes.client!.totalCompleted;
      expect(count / sent).toBeLessThan(REPEAT_RATE * 1.5);
      if (seed === 1) console.log('[6 seed 1]', r.session.why);
    }
  });

  it('6: with keys on at the store the same repeats charge nobody twice', () => {
    for (const seed of SEEDS) {
      const t = patched(
        applyChange(designAt(Q, 5), { kind: 'build', build: withRepeats }),
        'db',
        { idempotencyKeys: 1 },
      );
      const e = fresh(t, seed);
      runFor(e, 9000);
      expect(doubleChargesAt(e, e.snapshot().system.timeMs)).toBe(0);
      expect(checkAtMostOnce(e.readOpLog()!, 0, 7500).count).toBe(0);
    }
  });

  it('6 what-if: turning keys on stops the double charges while repeats keep coming', () => {
    for (const seed of SEEDS) {
      const r = drive(5, seed, { whatIf: true });
      expect(r.session.said).toMatch(
        /^Repeats kept arriving, yet recent double charges fell to 0\. A repeat with a saved key gets the old answer\.$/,
      );
      // The cable is still repeating.
      const repeating = r.engine.snapshot().duplicating ?? [];
      expect(repeating.length).toBeGreaterThan(0);
      if (seed === 1) console.log('[6 what-if seed 1]', r.session.said);
    }
  });
});

describe('every step and what-if ticks within the pace rule, at seeds 1 to 5', () => {
  it('stays inside the wait the whole course allows', () => {
    const worst: number[] = Q.steps.map(() => 0);
    const worstIf: number[] = Q.steps.map(() => 0);
    Q.steps.forEach((_, i) => {
      for (const seed of SEEDS) {
        for (const read of [0, 2300]) {
          const r = drive(i, seed, { whatIf: true, read });
          worst[i] = Math.max(worst[i]!, r.tookMs);
          worstIf[i] = Math.max(worstIf[i]!, r.whatIfMs);
        }
      }
    });
    console.log(
      '[worst tick ms per step]',
      worst.join(' '),
      '| what-ifs',
      worstIf.join(' '),
    );
    for (const w of [...worst, ...worstIf]) expect(w).toBeLessThanOrEqual(MAX_WAIT_MS);
  });
});

describe('the design', () => {
  it('step 6 starts from a fresh queue design that charges money and repeats on one cable', () => {
    const t = applyChange(withOrders(startDesign()), {
      kind: 'build',
      build: withRepeats,
    });
    expect(t.nodes.find((n) => n.id === 'db')?.config.chargeable).toBe(1);
    expect(t.nodes.find((n) => n.id === 'db')?.config.idempotencyKeys ?? 0).toBe(0);
    const fault = t.faults?.[0];
    expect(fault).toMatchObject({ action: 'duplicate', edgeId: 'worker->db' });
    expect(t.edges.some((e) => e.id === 'worker->db')).toBe(true);
  });

  it('retention is a total across lanes: the lag of a slowed group stops near the setting', () => {
    for (const seed of SEEDS) {
      for (const lanes of [LANES, MORE_LANES]) {
        const t = patched(
          patched(withShortRetention(logDesign()), 'broker', { partitions: lanes }),
          'billing',
          { serviceMs: SLOW_BILLING_MS, instances: MORE_LANES },
        );
        const { snap } = settle(t, seed, 8000);
        expect(lagOf(snap), `lanes ${lanes} seed ${seed}`).toBeLessThan(
          SHORT_RETENTION * 1.3,
        );
        expect(lagOf(snap)).toBeGreaterThan(SHORT_RETENTION * 0.8);
      }
    }
  });

  it('the first step starts without a queue, and the log step has two reader groups', () => {
    expect(startDesign().nodes.some((n) => n.kind === 'queue')).toBe(false);
    const log = withLog(withQueue(startDesign()));
    expect(log.edges.filter((e) => e.from === 'broker')).toHaveLength(2);
  });
});

describe('the copy', () => {
  // "99 in 100" style labels are not used here; any digit in a sentence is a hand-written result.
  const bare = (t: string) => t.replace(/\{\w+\}/g, '');

  it('writes no result by hand and uses no em dashes', () => {
    for (const s of Q.steps) {
      expect(bare(s.why)).not.toMatch(/\d/);
      if (s.whatIf) expect(bare(s.whatIf.say)).not.toMatch(/\d/);
      expect(s.banner).not.toMatch(/\d/);
      expect(s.whatIf?.label ?? '').not.toMatch(/\d/);
    }
    expect(JSON.stringify(Q)).not.toMatch(/—|–/);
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
    for (const s of Q.steps) {
      expect(s.predict).toBeDefined();
      expect(s.predict!.choices.length).toBeGreaterThanOrEqual(2);
      expect(s.predict!.choices.length).toBeLessThanOrEqual(3);
      expect(s.predict!.answer).toBeLessThan(s.predict!.choices.length);
    }
  });

  it('gives every step an interviewer line, a button and a what-if', () => {
    for (const s of Q.steps) {
      expect(s.interviewers?.ask.length ?? 0).toBeGreaterThan(10);
      expect(s.interviewers?.hint.length ?? 0).toBeGreaterThan(10);
      expect(s.act).toBeDefined();
      expect(s.whatIf).toBeDefined();
    }
  });

  it('labels quoted sizes as source or lesson assumptions, and the made-up example adds up', () => {
    for (const x of Q.intro!.quoted) {
      expect(x.by).toMatch(/ (assumes|shows)$/);
      expect(x.ref.href).toMatch(/^https:\/\//);
    }
    const made = Q.intro!.quoted.find((x) => x.by === 'This lesson assumes')!;
    expect(made.say).toContain('made-up');
    // 10,000 a second x 1 KB x 7 days x 3 copies.
    const bytes = 10_000 * 1000 * 7 * 24 * 3600 * 3;
    expect(Math.round(bytes / 1e12)).toBe(18);
    expect(made.say).toContain('about 18 TB');
  });

  it('never says a real company built it this way, and links only to https pages', () => {
    const w = Q.steps[Q.steps.length - 1]!.wrapUp!;
    expect(w.cannotShow.length).toBeGreaterThanOrEqual(3);
    expect(w.reading.length).toBeGreaterThanOrEqual(3);
    expect(w.reading.length).toBeLessThanOrEqual(5);
    for (const h of [
      ...w.cannotShow.map((c) => c.ref.href),
      ...w.reading.map((r) => r.ref.href),
      Q.intro!.how.by.href,
      Q.intro!.framing.ref.href,
    ])
      expect(h).toMatch(/^https:\/\//);
    expect(JSON.stringify(Q)).not.toMatch(
      /\b(LinkedIn|Uber|Netflix|Amazon|Google|Meta|Twitter)\b/,
    );
  });
});
