import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { checkAtMostOnce, timelineOf } from './oplog';
import type { OpLog } from './oplog';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode, Topology } from './types';

/**
 * Retries on a part that calls more than one thing per request.
 *
 * Checkout calls Payments and Orders for every order, and tries a failed call
 * again up to twice. Each failed call is its own retry: a failure at Orders
 * is tried again at Orders, and never sends Payments a second charge.
 */

function node(id: string, kind: NodeKind, patch: Partial<NodeConfig> = {}): SimNode {
  return {
    id,
    kind,
    label: id,
    x: 0,
    y: 0,
    config: { ...defaultConfig(kind), ...patch },
  };
}

function edge(from: string, to: string): SimEdge {
  return { id: `${from}->${to}`, from, to, weight: 1 };
}

function checkout(payErrors: number, ordersErrors: number, rps: number): Topology {
  return {
    nodes: [
      node('client', 'client', { rps }),
      node('checkout', 'service', { capacity: 64, serviceMs: 5, retries: 2 }),
      node('pay', 'service', {
        capacity: 64,
        serviceMs: 20,
        chargeable: 1,
        errorRate: payErrors,
      }),
      node('orders', 'service', {
        capacity: 64,
        serviceMs: 20,
        errorRate: ordersErrors,
      }),
    ],
    edges: [
      edge('client', 'checkout'),
      edge('checkout', 'pay'),
      edge('checkout', 'orders'),
    ],
  };
}

/** Run to `untilMs` with every request followed. `during` runs once, `atMs` in. */
function run(
  topology: Topology,
  untilMs: number,
  during?: { atMs: number; run: (engine: Engine) => void },
): OpLog {
  const engine = new Engine(topology, 1);
  engine.startOpLog({ follow: 'all' });
  while (engine.now < untilMs - 1e-9) {
    if (during && engine.now === during.atMs) during.run(engine);
    engine.advance(100);
  }
  const log = engine.readOpLog();
  if (log === null) throw new Error('no log');
  return log;
}

/**
 * Every request the client sent before `beforeMs`, which has had time to
 * finish all its tries, with the attempts checkout sent down each edge.
 */
function sendsBefore(log: OpLog, beforeMs: number): Record<string, number[]>[] {
  const out: Record<string, number[]>[] = [];
  for (let i = 0; i < log.invokeMs.length; i++) {
    if (!(log.invokeMs[i] < beforeMs)) continue;
    const tl = timelineOf(log, log.ridBase + i);
    if (tl === null) continue;
    const sends: Record<string, number[]> = { pay: [], orders: [] };
    for (const ev of tl.events) {
      if (ev.type === 'send' && ev.from === 'checkout') sends[ev.to].push(ev.attempt);
    }
    out.push(sends);
  }
  return out;
}

describe('retries on a part that calls two things', () => {
  it('tries each failed call again down its own edge', () => {
    // Both always fail, so every request is tried three times at each.
    const sends = sendsBefore(run(checkout(1, 1, 20), 3000), 2000);
    expect(sends.length).toBeGreaterThan(30);
    for (const s of sends) expect(s).toEqual({ pay: [0, 1, 2], orders: [0, 1, 2] });
  });

  it('never sends a call again because its sibling failed', () => {
    // Payments never fails, so it is called once per request whatever
    // Orders does.
    const sends = sendsBefore(run(checkout(0, 1, 20), 3000), 2000);
    expect(sends.length).toBeGreaterThan(30);
    for (const s of sends) expect(s).toEqual({ pay: [0], orders: [0, 1, 2] });
  });

  it('charges nobody twice when both calls fail now and then', () => {
    const engine = new Engine(checkout(0.5, 0.5, 100), 1);
    engine.startOpLog();
    while (engine.now < 15_000 - 1e-9) engine.advance(100);
    const log = engine.readOpLog();
    if (log === null) throw new Error('no log');
    const found = checkAtMostOnce(log, 0, 15_000);
    expect(found.checked).toBeGreaterThan(1000);
    expect(found.count).toBe(0);
  });

  it('keeps each retry on its own edge across a pause', () => {
    // Checkout stops for 200ms while retries are waiting out their backoff;
    // they are held while it is paused and sent when it carries on.
    const log = run(checkout(1, 1, 200), 3000, {
      atMs: 1000,
      run: (engine) => engine.injectFailure('checkout', 'pause', { pauseMs: 200 }),
    });
    const sends = sendsBefore(log, 2000);
    expect(sends.length).toBeGreaterThan(300);
    for (const s of sends) expect(s).toEqual({ pay: [0, 1, 2], orders: [0, 1, 2] });

    // Some retries were decided before the pause and sent after it, so the
    // case above is the one this test is for.
    let heldOver = 0;
    for (let i = 0; i < log.invokeMs.length; i++) {
      const events = timelineOf(log, log.ridBase + i)?.events ?? [];
      for (const r of events) {
        if (r.type !== 'retry' || r.t >= 1000) continue;
        const sent = events.find(
          (s) =>
            s.type === 'send' &&
            s.from === 'checkout' &&
            s.to === r.to &&
            s.attempt === r.attempt,
        );
        if (sent && sent.t >= 1200) heldOver++;
      }
    }
    expect(heldOver).toBeGreaterThan(0);
  });
});
