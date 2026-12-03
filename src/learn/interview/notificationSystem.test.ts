import { describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import type { NodeConfig, SimSnapshot, Topology } from '../../sim/types';
import { SENDERS_RPS } from './notificationSystem.designs';
import { probeValue } from '../exampleTask';
import { checkAtMostOnce } from '../../sim/oplog';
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
import { NOTIFICATION_SYSTEM as Q } from './notificationSystem';

/* ------------------------------------------------------------------ *
 * The lessons, run on the real engine.
 *
 * Each step is driven the way a student would: the design opens, the run
 * goes on while they think, the button is pressed, and the session is fed
 * a snapshot ten times a second until it ticks. What is asserted is the
 * claim the step teaches, so a change to the engine that stops the lesson
 * from happening fails here, before it reaches a student.
 * ------------------------------------------------------------------ */

const SEEDS = [1, 2, 3, 4, 5];
/** What a student spends reading before pressing the button. */
const THINK_MS = 4000;
const FRAME_MS = 16;

interface Run {
  readonly session: Session;
  readonly snap: SimSnapshot;
  readonly topology: Topology;
  readonly engine: Engine;
  /** Simulated ms from the button to the tick. */
  readonly tookMs: number;
}

function runFor(engine: Engine, ms: number): void {
  for (let t = 0; t < ms; t += FRAME_MS) engine.advance(FRAME_MS);
}

/** Drive step `i` to its sentence, then optionally its what-if. */
function drive(
  i: number,
  seed: number,
  opts: { whatIf?: boolean; from?: Run } = {},
): Run {
  const step = Q.steps[i]!;
  let topology = opts.from?.topology ?? designAt(Q, i);
  let engine = new Engine(topology, seed);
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
    else engine = new Engine(topology, seed);
    s = acted(s);
  }
  let snap = engine.snapshot();
  let waited = 0;
  while (s.phase === 'watch' && waited < 60_000) {
    runFor(engine, 100);
    waited += 100;
    snap = engine.snapshot();
    s = advanceSession(s, step, topology, snap);
  }
  expect(s.phase, `step ${i} seed ${seed} never ticked`).toBe('why');
  const done: Run = { session: s, snap, topology, engine, tookMs: waited };
  if (!opts.whatIf) return done;

  const w = step.whatIf!;
  if (w.patch) {
    engine.updateNodeConfig(w.node, w.patch);
    topology = applyChange(topology, { kind: 'config', node: w.node, patch: w.patch });
  } else engine.recordFailure(w.node, w.fault!, w.opts);
  s = asked(s);
  waited = 0;
  while (s.phase === 'ask' && waited < 60_000) {
    runFor(engine, 100);
    waited += 100;
    snap = engine.snapshot();
    s = advanceSession(s, step, topology, snap);
  }
  expect(s.phase, `what-if ${i} seed ${seed} never ticked`).toBe('asked');
  return { ...done, session: s, snap, tookMs: waited };
}

const node = (snap: SimSnapshot, id: string) => snap.nodes[id]!;
const val = (r: Run, p: Parameters<typeof probeValue>[0]) =>
  probeValue(p, r.topology, r.snap) ?? Number.NaN;

function withConfig(t: Topology, id: string, patch: Partial<NodeConfig>): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === id ? { ...n, config: { ...n.config, ...patch } } : n,
    ),
  };
}

/** The mean of a reading, sampled every 100 ms, over a stretch of a run. */
function meanOver(e: Engine, ms: number, read: (s: SimSnapshot) => number): number {
  let sum = 0;
  let n = 0;
  for (let at = 0; at < ms; at += 100) {
    runFor(e, 100);
    sum += read(e.snapshot());
    n++;
  }
  return sum / n;
}

describe('every step holds its lesson, at several seeds', () => {
  it('a: waiting on the provider holds the service busy, and a slow provider fails every sender', () => {
    expect(Q.steps[0]!.predict!.answer).toBe(1);
    for (const seed of SEEDS) {
      const r = drive(0, seed);
      expect(r.snap.system.errorRate).toBeLessThan(0.05);
      // The service does 4 ms of its own work but is held far longer by the wait.
      const slots = 32;
      const own = (SENDERS_RPS * 4) / 1000 / slots;
      expect(val(r, { of: 'busy', node: 'notify' })).toBeGreaterThan(own * 3);
      expect(r.session.why).toMatch(/^Our service does only a few milliseconds/);
      const w = drive(0, seed, { whatIf: true });
      expect(w.session.peaks.failRate).toBeGreaterThan(0.3);
      expect(w.session.peaks.p99).toBeGreaterThan(1000);
      expect(w.session.said).toMatch(
        /^With the provider slow, \d+% of requests failed/,
      );
      if (seed === 1) {
        console.log('[a seed 1]', r.tookMs, 'ms', r.session.why);
        console.log('[a what-if seed 1]', w.tookMs, 'ms', w.session.said);
      }
    }
  });

  it('b: with a slow provider and no queue senders fail; with the queue they stay fast while the line grows', () => {
    expect(Q.steps[1]!.predict!.answer).toBe(1);
    for (const seed of SEEDS) {
      const e = new Engine(designAt(Q, 1), seed);
      runFor(e, 4000);
      const failing = meanOver(e, 6000, (s) => s.system.errorRate);
      expect(failing).toBeGreaterThan(0.1);
      const r = drive(1, seed);
      expect(r.snap.system.errorRate).toBeLessThan(0.02);
      expect(r.snap.system.p99).toBeLessThan(100);
      expect(r.session.peaks.queuePeak).toBeGreaterThanOrEqual(150);
      expect(val(r, { of: 'waiting', node: 'queue' })).toBeGreaterThan(100);
      const w = drive(1, seed, { whatIf: true });
      expect(w.session.peaks.queuePeak).toBeGreaterThanOrEqual(700);
      expect(w.session.peaks.p99).toBeLessThan(100);
      expect(w.snap.system.errorRate).toBeLessThan(0.02);
      if (seed === 1) {
        console.log('[b seed 1]', r.tookMs, 'ms', r.session.why);
        console.log('[b what-if seed 1]', w.tookMs, 'ms', w.session.said);
      }
    }
  });

  it('b: a queue with a small limit turns work away once it is full', () => {
    for (const seed of SEEDS) {
      const r = drive(1, seed);
      const small = withConfig(r.topology, 'queue', { queueLimit: 100 });
      const e = new Engine(small, seed);
      runFor(e, 15_000);
      const s = e.snapshot();
      expect(s.system.errorRate).toBeGreaterThan(0.1);
    }
  });

  it('c: on one shared line a slow email provider holds push back; a line each frees it', () => {
    expect(Q.steps[2]!.predict!.answer).toBe(1);
    for (const seed of SEEDS) {
      const e = new Engine(designAt(Q, 2), seed);
      runFor(e, 10_000);
      const shared = e.snapshot();
      // Push is half of what is sent: about 100 a second.
      expect(node(shared, 'prov-push').throughput).toBeLessThan(60);
      expect(node(shared, 'queue').queued).toBeGreaterThan(500);
      const r = drive(2, seed);
      expect(node(r.snap, 'q-push').queued).toBeLessThan(10);
      expect(node(r.snap, 'q-email').queued).toBeGreaterThanOrEqual(150);
      expect(node(r.snap, 'prov-push').throughput).toBeGreaterThan(85);
      expect(node(r.snap, 'prov-push').throughput).toBeGreaterThan(
        node(shared, 'prov-push').throughput * 1.5,
      );
      expect(node(r.snap, 'prov-sms').throughput).toBeGreaterThan(25);
      expect(node(r.snap, 'q-sms').queued).toBeLessThan(10);
      expect(r.session.why).toMatch(
        /^With one shared line, up to \d+ messages of every channel were waiting, push ones among them\. With a line each, the push line never held more than \d+ waiting/,
      );
      // The "before" figures in the sentence are the shared line's own, read at the press.
      expect(r.session.peaks.sharedWaiting).toBeGreaterThan(100);
      const w = drive(2, seed, { whatIf: true });
      expect(w.session.peaks.emailWaiting).toBeGreaterThanOrEqual(450);
      expect(node(w.snap, 'prov-push').throughput).toBeGreaterThan(85);
      expect(node(w.snap, 'q-push').queued).toBeLessThan(10);
      if (seed === 1) {
        console.log('[c seed 1]', r.tookMs, 'ms', r.session.why);
        console.log('[c what-if seed 1]', w.tookMs, 'ms', w.session.said);
      }
    }
  });

  it('d: retries make a lost message rare: well under one in a hundred, and the shelf only grows', () => {
    expect(Q.steps[3]!.predict!.answer).toBe(1);
    for (const seed of SEEDS) {
      const r = drive(3, seed);
      expect(val(r, { of: 'deadLetters', node: 'retryq' })).toBeGreaterThanOrEqual(1);
      expect(r.session.peaks.redeliveryRate).toBeGreaterThan(3);
      expect(r.tookMs).toBeLessThan(25_000);
      // The share the sentence quotes is the one the prediction names.
      expect(val(r, { of: 'deadShare', node: 'retryq' })).toBeLessThan(0.01);
      // Over a longer run: the share of messages that ran out of tries.
      const e = new Engine(r.topology, seed);
      let shelf = 0;
      for (let at = 0; at < 40_000; at += 1000) {
        runFor(e, 1000);
        const now = node(e.snapshot(), 'retryq').deadLetters ?? 0;
        expect(now).toBeGreaterThanOrEqual(shelf);
        shelf = now;
      }
      const q = node(e.snapshot(), 'retryq');
      expect(shelf / q.totalCompleted).toBeLessThan(0.01);
      // And without retries the failure rate itself is what is lost.
      const bare = withConfig(r.topology, 'retryq', { retries: 0 });
      const b = new Engine(bare, seed);
      runFor(b, 30_000);
      const bq = node(b.snapshot(), 'retryq');
      expect((bq.deadLetters ?? 0) / bq.totalCompleted).toBeGreaterThan(0.1);
      const w = drive(3, seed, { whatIf: true });
      expect(val(w, { of: 'deadLetters', node: 'retryq' })).toBeGreaterThanOrEqual(60);
      expect(w.session.peaks.redeliveryRate).toBeGreaterThan(50);
      expect(w.session.said).toMatch(
        /^With the provider down, \d+ messages ran out of tries/,
      );
      if (seed === 1) {
        console.log('[d seed 1]', r.tookMs, 'ms', r.session.why);
        console.log('[d what-if seed 1]', w.tookMs, 'ms', w.session.said);
      }
    }
  });

  it('e: a late answer makes the sender send twice; the provider remembering IDs stops it', () => {
    expect(Q.steps[4]!.predict!.answer).toBe(1);
    const check = (t: Topology, seed: number) => {
      const e = new Engine(t, seed);
      e.startOpLog();
      runFor(e, 20_000);
      return checkAtMostOnce(e.readOpLog()!, 0, 20_000);
    };
    for (const seed of SEEDS) {
      const before = designAt(Q, 4);
      const off = check(before, seed);
      expect(off.count).toBeGreaterThan(50);
      expect(off.checked).toBeGreaterThan(500);
      const keyed = applyChange(before, Q.steps[4]!.act!.change);
      expect(keyed.nodes.find((n) => n.id === 'provider')!.config.idempotencyKeys).toBe(
        1,
      );
      const on = check(keyed, seed);
      expect(on.count).toBe(0);
      expect(on.checked).toBeGreaterThan(500);
      const r = drive(4, seed);
      expect(r.session.peaks.redeliveryRate).toBeGreaterThan(5);
      expect(val(r, { of: 'repeats', node: 'phone', against: 'retryq' })).toBeLessThan(
        5,
      );
      const w = drive(4, seed, { whatIf: true });
      expect(
        val(w, { of: 'repeats', node: 'phone', against: 'retryq' }),
      ).toBeGreaterThanOrEqual(40);
      if (seed === 1) {
        console.log('[e seed 1]', r.tookMs, 'ms', r.session.why);
        console.log('[e what-if seed 1]', w.tookMs, 'ms', w.session.said);
        console.log(
          '  double charges off',
          off.count,
          'of',
          off.checked,
          'on',
          on.count,
        );
      }
    }
  });

  it('f: a shedder keeps urgent traffic and turns low priority away; a plain limiter cannot tell them apart', () => {
    expect(Q.steps[5]!.predict!.answer).toBe(1);
    for (const seed of SEEDS) {
      const r = drive(5, seed);
      const p = r.session.peaks;
      expect(p.offeredRps).toBeGreaterThan(1000);
      expect(p.highKept).toBeGreaterThan(600);
      expect(p.highRefused).toBeLessThan(p.highKept * 0.1);
      expect(p.lowRefused).toBeGreaterThan(p.highRefused! * 3);
      expect(p.lowRefused).toBeGreaterThan(200);
      // The same bucket with no priorities turns away urgent traffic too.
      const before = designAt(Q, 5);
      const limited = {
        ...applyChange(before, Q.steps[5]!.act!.change),
      };
      const plain: Topology = {
        ...limited,
        nodes: limited.nodes.map((n) =>
          n.id === 'shedder' ? { ...n, kind: 'ratelimiter' as const } : n,
        ),
      };
      const e = new Engine(plain, seed);
      runFor(e, 4000);
      let worst = 0;
      for (let at = 0; at < 14_000; at += 100) {
        runFor(e, 100);
        const s = node(e.snapshot(), 'shedder');
        if (s.arrivalRate > 1000)
          worst = Math.max(worst, (s.throttledRate ?? 0) / s.arrivalRate);
      }
      expect(worst).toBeGreaterThan(0.2);
      // And without any gate the lines behind grow longer.
      const open = new Engine(before, seed);
      let peakOpen = 0;
      runFor(open, 4000);
      for (let at = 0; at < 14_000; at += 100) {
        runFor(open, 100);
        peakOpen = Math.max(peakOpen, node(open.snapshot(), 'q-push').queued);
      }
      expect(peakOpen).toBeGreaterThan(p.queuePeak! * 1.2);
      const w = drive(5, seed, { whatIf: true });
      expect(w.session.peaks.lowRefused).toBeGreaterThan(p.lowRefused!);
      expect(w.session.peaks.highKept).toBeGreaterThan(600);
      if (seed === 1) {
        console.log('[f seed 1]', r.tookMs, 'ms', r.session.why);
        console.log('[f what-if seed 1]', w.tookMs, 'ms', w.session.said);
        console.log(
          '  plain limiter worst refused share',
          worst.toFixed(2),
          'open queue',
          peakOpen,
        );
      }
    }
  });

  it('g: the finished design settles', () => {
    for (const seed of SEEDS) {
      const r = drive(6, seed);
      expect(r.snap.system.errorRate).toBeLessThan(0.05);
      expect(node(r.snap, 'q-push').queued).toBeLessThan(10);
      expect(val(r, { of: 'repeats', node: 'phone', against: 'retryq' })).toBeLessThan(
        5,
      );
      expect(r.session.why).toMatch(/^Final numbers: senders get \d+ answers a second/);
      if (seed === 1) console.log('[g seed 1]', r.tookMs, 'ms', r.session.why);
    }
  });
});

describe('the copy', () => {
  const sentences = Q.steps.flatMap((s) => [
    s.banner,
    s.why,
    s.whatIf?.say ?? '',
    s.predict?.ask ?? '',
    ...(s.predict?.choices ?? []),
    s.act?.label ?? '',
    s.whatIf?.label ?? '',
    s.interviewers?.ask ?? '',
    s.interviewers?.hint ?? '',
    ...(s.wrapUp?.cannotShow.map((c) => c.say) ?? []),
    ...(s.wrapUp?.reading.map((r) => r.note) ?? []),
    ...(Q.intro
      ? [
          ...Q.intro.does,
          ...Q.intro.how.lines,
          ...Q.intro.quoted.map((q) => q.say),
          Q.intro.method,
          Q.intro.framing.say,
        ]
      : []),
  ]);

  it('has no em dash', () => {
    for (const t of sentences) expect(t).not.toMatch(/—|–/);
  });

  it('writes no result number by hand into a why or a what-if', () => {
    for (const s of Q.steps) {
      const bare = (t: string) => t.replace(/\{\w+\}/g, '').replace('99 in 100', '');
      expect(bare(s.why)).not.toMatch(/\d/);
      if (s.whatIf) expect(bare(s.whatIf.say)).not.toMatch(/\d/);
    }
  });

  it('puts digits only in the question screen, hints and guesses, as labelled quotes with links', () => {
    expect(Q.intro).toBeDefined();
    for (const q of Q.intro!.quoted) {
      expect(q.by).toMatch(/ assumes$/);
      expect(q.ref.href).toMatch(/^https:\/\//);
    }
    for (const s of Q.steps) {
      expect(s.banner).not.toMatch(/\d/);
      expect(s.whatIf?.label ?? '').not.toMatch(/\d/);
      expect(s.act?.label ?? '').not.toMatch(/\d/);
    }
  });

  it('links only to https pages, with limits and between three and five readings in the wrap-up', () => {
    const w = Q.steps[Q.steps.length - 1]!.wrapUp!;
    expect(w.cannotShow.length).toBeGreaterThanOrEqual(7);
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

  it('gives every step but the wrap-up a guess, and keeps banners short', () => {
    for (const s of Q.steps.slice(0, -1)) expect(s.predict).toBeDefined();
    for (const s of Q.steps) {
      const n = s.banner.split(/(?<=[.!?])\s+/).length;
      expect(n).toBeLessThanOrEqual(4);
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

  it('puts the right choice at a valid index in every question', () => {
    for (const s of Q.steps) {
      if (!s.predict) continue;
      expect(s.predict.choices.length).toBeGreaterThanOrEqual(2);
      expect(s.predict.choices.length).toBeLessThanOrEqual(3);
      expect(s.predict.answer).toBeLessThan(s.predict.choices.length);
    }
  });

  it('never claims a real company built it this way', () => {
    for (const t of sentences)
      expect(t).not.toMatch(
        /how (LinkedIn|Uber|Amazon|Google|Meta|Twilio)\b.*(send|built)/i,
      );
  });
});
