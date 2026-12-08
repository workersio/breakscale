import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine, MAX_HOP_DEPTH, MAX_LOOP_CALLS } from './engine';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode, Topology } from './types';

/**
 * A stream broker hands each message to its consumers later, detached from
 * the request that published it. A 0 ms loop through one used to start every
 * lap at hop 0 with a fresh loop budget, so advance() never returned (#160).
 * Calls are counted through sendChild and capped so a regression fails
 * instead of hanging the run.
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

const edge = (id: string, from: string, to: string): SimEdge => ({
  id,
  from,
  to,
  weight: 1,
});

const RUNAWAY = 2_000_000;
let calls = 0;
function countCalls(): void {
  calls = 0;
  const proto = Engine.prototype as unknown as Record<
    string,
    (...a: unknown[]) => unknown
  >;
  const send = proto.sendChild as (...a: unknown[]) => unknown;
  vi.spyOn(proto, 'sendChild').mockImplementation(function (this: unknown, ...a) {
    if (++calls > RUNAWAY) throw new Error(`runaway: over ${RUNAWAY} calls`);
    return send.apply(this, a);
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

const CYCLE: Topology = {
  nodes: [
    node('c', 'client', { rps: 20, timeoutMs: 0 }),
    node('sb', 'streambroker', {
      serviceMs: 0,
      serviceCv: 0,
      partitions: 4,
      queueLimit: 32,
    }),
    node('svc', 'service', { capacity: 8, serviceMs: 0, serviceCv: 0 }),
  ],
  edges: [edge('e1', 'c', 'sb'), edge('e2', 'sb', 'svc'), edge('e3', 'svc', 'sb')],
};

describe('a 0 ms loop through a stream broker (#160 BS-01)', () => {
  it('stops in bounded work and counts the stop as a loop', () => {
    countCalls();
    const engine = new Engine(CYCLE, 996);
    engine.advance(100);
    const s = engine.snapshot();
    const roots = s.system.totalRequests;
    console.log(
      `broker loop: ${roots} requests, ${calls} calls, stops ${JSON.stringify(s.loopStops)}`,
    );
    expect(roots).toBeGreaterThan(0);
    expect(calls).toBeLessThanOrEqual(roots * (MAX_LOOP_CALLS + 2 * MAX_HOP_DEPTH));
    expect(Object.values(s.loopStops ?? {}).reduce((a, b) => a + b, 0)).toBeGreaterThan(
      0,
    );
  });

  it('still delivers every publish when there is no loop', () => {
    const engine = new Engine(
      { nodes: CYCLE.nodes, edges: CYCLE.edges.slice(0, 2) },
      996,
    );
    engine.advance(100);
    const s = engine.snapshot();
    expect(s.nodes['svc']?.totalCompleted).toBeGreaterThan(0);
    expect(s.loopStops).toBeUndefined();
  });
});
