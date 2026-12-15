import { describe, expect, it } from 'vitest';
import { pumpJob } from './breakitJob';
import type { BreakJobResult } from './breakitJob';
import { DEFAULT_OPTIONS, runSearch } from './sim/breakit';
import { PRESETS } from './sim/presets';

/* Where the search runs never changes what it finds: the worker and the
   main-thread fallback step one generator, in slices of any size. */
describe('break it job', () => {
  it('pumped in slices, gives what a straight run gives', () => {
    const p = PRESETS.find((x) => x.id === 'cache-aside');
    if (!p) throw new Error('cache-aside');
    const goal = { metric: 'errorRate' as const, max: 1 };
    const straight = runSearch(p.topology, goal, DEFAULT_OPTIONS);
    let out: BreakJobResult | null = null;
    const queue: (() => void)[] = [];
    // A zero budget runs one step per slice, the smallest slice there is.
    const ctl = pumpJob(
      {
        kind: 'search',
        design: p.topology,
        goal,
        opts: DEFAULT_OPTIONS,
        remembered: [],
      },
      0,
      () => {},
      (r) => {
        out = r;
      },
      (fn) => queue.push(fn),
    );
    let slices = 0;
    while (queue.length > 0) {
      const fn = queue.shift() as () => void;
      if (slices === 20) {
        ctl.pause();
        ctl.resume();
      }
      fn();
      slices++;
    }
    expect(slices).toBeGreaterThan(20);
    expect(out).toEqual({ kind: 'search', result: straight });
  });

  describe('controls called from inside onProgress', () => {
    const job = (): Parameters<typeof pumpJob>[0] => {
      const p = PRESETS.find((x) => x.id === 'cache-aside');
      if (!p) throw new Error('cache-aside');
      return {
        kind: 'search',
        design: p.topology,
        goal: { metric: 'errorRate' as const, max: 1 },
        opts: DEFAULT_OPTIONS,
        remembered: [],
      };
    };

    /** Pump with a zero budget; `react` runs inside the first onProgress. */
    const pump = (
      react: (ctl: ReturnType<typeof pumpJob>) => void,
    ): {
      ctl: ReturnType<typeof pumpJob>;
      queue: (() => void)[];
      done: () => number;
      progressed: () => number;
      maxQueued: () => number;
    } => {
      const queue: (() => void)[] = [];
      let dones = 0;
      let progress = 0;
      let max = 0;
      // eslint-disable-next-line prefer-const -- onProgress closes over ctl
      let ctl!: ReturnType<typeof pumpJob>;
      ctl = pumpJob(
        job(),
        0,
        () => {
          progress++;
          if (progress === 1) react(ctl);
        },
        () => {
          dones++;
        },
        (fn) => {
          queue.push(fn);
          max = Math.max(max, queue.length);
        },
      );
      return {
        ctl,
        queue,
        done: () => dones,
        progressed: () => progress,
        maxQueued: () => max,
      };
    };

    /** Run slices until the first onProgress has fired. */
    const untilProgress = (h: ReturnType<typeof pump>): void => {
      while (h.progressed() === 0 && h.queue.length > 0)
        (h.queue.shift() as () => void)();
    };

    it('stop() there leaves no slice queued', () => {
      const h = pump((c) => c.stop());
      untilProgress(h);
      expect(h.progressed()).toBe(1);
      expect(h.queue.length).toBe(0);
      expect(h.done()).toBe(0);
    });

    it('pause() there leaves no slice queued until resume()', () => {
      const h = pump((c) => c.pause());
      untilProgress(h);
      expect(h.queue.length).toBe(0);
      h.ctl.resume();
      expect(h.queue.length).toBe(1);
      h.ctl.resume();
      expect(h.queue.length).toBe(1);
    });

    it('pause() then resume() there queues one slice, and the job finishes once', () => {
      const h = pump((c) => {
        c.pause();
        c.resume();
      });
      untilProgress(h);
      expect(h.queue.length).toBe(1);
      while (h.queue.length > 0) {
        expect(h.queue.length).toBe(1);
        (h.queue.shift() as () => void)();
      }
      expect(h.maxQueued()).toBe(1);
      expect(h.done()).toBe(1);
    });
  });
});
