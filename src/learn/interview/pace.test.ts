import { afterEach, describe, expect, it } from 'vitest';
import { Engine } from '../../sim/engine';
import type { Topology } from '../../sim/types';
import { setDoubleChargeReader, setOldReadReader } from '../exampleTask';
import { doubleChargesAt } from './doubleCharges';
import { oldReadsAt } from './oldReads';
import { QUESTIONS } from './questions';
import {
  acted,
  advanceSession,
  applyChange,
  asked,
  choose,
  designAt,
  enter,
} from './session';
import type { Question } from './types';

/* ------------------------------------------------------------------ *
 * How long each step takes to tick, in simulated time.
 *
 * The app advances the engine by real frame time at the default 1x speed,
 * so one simulated second is one second of the student's wait, and the
 * session is fed a snapshot ten times a second. A step (or its what-if)
 * must therefore tick within MAX_WAIT_MS of simulated time after the
 * button, or after the step opens when it has no button.
 * ------------------------------------------------------------------ */

/** About 8 s of wall time at 1x, plus one snapshot interval of slack. */
const MAX_WAIT_MS = 8000;
const SEEDS = [1, 2, 3, 4, 5];
/** How long a student may read before the button, and before the what-if: bursts and restarts land at other moments. */
const THINKS = [3500, 6000];
const READS = [0, 2300];
const FRAME_MS = 16;

function runFor(engine: Engine, ms: number): void {
  for (let t = 0; t < ms; t += FRAME_MS) engine.advance(FRAME_MS);
}

function fresh(topology: Topology, seed: number): Engine {
  const engine = new Engine(topology, seed);
  // As the app does: the log starts the first time a reading asks for it.
  setDoubleChargeReader((s) => {
    if (engine.readOpLog() === null) engine.startOpLog();
    return doubleChargesAt(engine, s.system.timeMs);
  });
  setOldReadReader((s) => {
    if (engine.readOpLog() === null) engine.startOpLog();
    return oldReadsAt(engine, s.system.timeMs);
  });
  return engine;
}

afterEach(() => {
  setDoubleChargeReader(null);
  setOldReadReader(null);
});

interface Wait {
  readonly step: number;
  readonly seed: number;
  readonly part: 'step' | 'what-if';
  readonly ms: number;
}

/** Simulated ms from the button (or the step opening) to the sentence, per step and what-if. */
function waits(q: Question, seed: number, think: number, read: number): Wait[] {
  const out: Wait[] = [];
  q.steps.forEach((step, i) => {
    let topology = designAt(q, i);
    let engine = fresh(topology, seed);
    let s = enter(q, i);
    const wait = step.act ? think : 0;
    for (let at = 0; at < wait; at += 100) {
      runFor(engine, 100);
      s = advanceSession(s, step, topology, engine.snapshot());
    }
    if (s.phase === 'predict') s = choose(s, step.predict?.answer ?? 0);
    if (step.act) {
      const c = step.act.change;
      topology = applyChange(topology, c);
      if (c.kind === 'config') engine.updateNodeConfig(c.node, c.patch);
      else engine = fresh(topology, seed);
      s = acted(s);
    }
    let ms = 0;
    while (s.phase === 'watch' && ms < 90_000) {
      runFor(engine, 100);
      ms += 100;
      s = advanceSession(s, step, topology, engine.snapshot());
    }
    out.push({ step: i, seed, part: 'step', ms: s.phase === 'watch' ? Infinity : ms });
    const w = step.whatIf;
    if (!w || s.phase !== 'why') return;
    for (let at = 0; at < read; at += 100) {
      runFor(engine, 100);
      s = advanceSession(s, step, topology, engine.snapshot());
    }
    if (w.patch) {
      engine.updateNodeConfig(w.node, w.patch);
      topology = applyChange(topology, {
        kind: 'config',
        node: w.node,
        patch: w.patch,
      });
    } else if (w.fault) engine.recordFailure(w.node, w.fault, w.opts);
    s = asked(s);
    ms = 0;
    while (s.phase === 'ask' && ms < 90_000) {
      runFor(engine, 100);
      ms += 100;
      s = advanceSession(s, step, topology, engine.snapshot());
    }
    out.push({ step: i, seed, part: 'what-if', ms: s.phase === 'ask' ? Infinity : ms });
  });
  return out;
}

// Each case runs a whole question at five seeds and several reading speeds,
// which a slow runner (Windows CI) can stretch past the 30s default.
describe(
  'every step ticks within a few seconds of simulated time',
  { timeout: 120_000 },
  () => {
    for (const q of QUESTIONS) {
      it(`${q.id}: within ${MAX_WAIT_MS} ms at seeds 1 to 5`, () => {
        const all = SEEDS.flatMap((seed) =>
          THINKS.flatMap((think) =>
            READS.flatMap((read) => waits(q, seed, think, read)),
          ),
        );
        const slow = all.filter((w) => w.ms > MAX_WAIT_MS);
        expect(
          slow.map((w) => `step ${w.step + 1} ${w.part} seed ${w.seed}: ${w.ms} ms`),
        ).toEqual([]);
      });
    }
  },
);
