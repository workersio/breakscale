import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode } from './types';

/**
 * A half-open breaker or sidecar lets a probe through and waits for its
 * answer. A probe that ended locally (the node's own error roll) never got an
 * answer and used to leave the gate shut for good (#160 BS-03), and a call
 * admitted before the circuit opened could answer during half-open and close
 * it as if it were a probe (#160 BS-H12).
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
function step(engine: Engine, totalMs: number, dt = 10): void {
  for (let t = 0; t < totalMs; t += dt) engine.advance(dt);
}

describe('a locally failed probe releases the half-open gate (#160 BS-03)', () => {
  it('breaker recovers once its own errors fault clears', () => {
    const engine = new Engine(
      {
        nodes: [
          node('c', 'client', { rps: 100, timeoutMs: 200 }),
          node('brk', 'breaker', {
            errorThreshold: 0.5,
            windowMs: 1000,
            openMs: 200,
            halfOpenProbes: 1,
          }),
          node('svc', 'service', { capacity: 16, serviceMs: 10, serviceCv: 0 }),
        ],
        edges: [edge('e1', 'c', 'brk'), edge('e2', 'brk', 'svc')],
      },
      505,
    );
    engine.injectFailure('svc', 'crash');
    step(engine, 200);
    expect(engine.snapshot().nodes['brk']!.breakerState).toBe('open');
    engine.clearFailure('svc');
    engine.injectFailure('brk', 'errors', { rate: 1.0 });
    step(engine, 250);
    engine.clearFailure('brk');
    step(engine, 1000);
    const snap = engine.snapshot();
    expect(snap.nodes['brk']!.breakerState).toBe('closed');
    expect(snap.system.goodputRps).toBeGreaterThan(0);
  });

  it('sidecar recovers once its own errors fault clears', () => {
    const engine = new Engine(
      {
        nodes: [
          node('c', 'client', { rps: 100, timeoutMs: 500 }),
          node('sc', 'sidecar', {
            capacity: 1,
            serviceMs: 50,
            serviceCv: 0,
            queueLimit: 0,
            outlierAfter: 2,
            openMs: 200,
          }),
          node('svc', 'service', { capacity: 16, serviceMs: 10, serviceCv: 0 }),
        ],
        edges: [edge('e1', 'c', 'sc'), edge('e2', 'sc', 'svc')],
      },
      506,
    );
    engine.injectFailure('svc', 'crash');
    step(engine, 400);
    expect(engine.snapshot().nodes['sc']!.breakerState).toBe('open');
    engine.clearFailure('svc');
    engine.injectFailure('sc', 'errors', { rate: 1.0 });
    step(engine, 300);
    engine.clearFailure('sc');
    step(engine, 1500);
    const snap = engine.snapshot();
    expect(snap.nodes['sc']!.breakerState).toBe('closed');
    expect(snap.system.goodputRps).toBeGreaterThan(0);
  });
});

describe('only probes close a half-open breaker (#160 BS-H12)', () => {
  it('calls admitted before the circuit opened do not count as probes', () => {
    const engine = new Engine(
      {
        nodes: [
          node('client', 'client', { rps: 100, timeoutMs: 0, retries: 0 }),
          node('cb', 'breaker', {
            errorThreshold: 0.5,
            windowMs: 5000,
            openMs: 100,
            halfOpenProbes: 3,
          }),
          node('svc', 'service', {
            capacity: 32,
            queueLimit: 32,
            serviceMs: 250,
            serviceCv: 0,
          }),
        ],
        edges: [edge('client->cb', 'client', 'cb'), edge('cb->svc', 'cb', 'svc')],
      },
      1,
    );
    step(engine, 50, 5);
    expect(engine.snapshot().nodes['svc']!.inFlight).toBeGreaterThan(0);
    engine.cutEdge('cb->svc');
    while (engine.now < 200 && engine.snapshot().nodes['cb']!.breakerState !== 'open') {
      engine.advance(5);
    }
    engine.restoreEdge('cb->svc');
    engine.updateNodeConfig('svc', { serviceMs: 5000 });
    step(engine, 110, 5);
    expect(engine.snapshot().nodes['cb']!.breakerState).toBe('half-open');
    while (engine.now < 350) engine.advance(5);
    const snap = engine.snapshot();
    expect(snap.nodes['svc']!.inFlight).toBeGreaterThan(0);
    expect(snap.nodes['cb']!.breakerState).not.toBe('closed');
  });
});
