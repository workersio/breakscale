import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { OUTCOME_OK } from './oplog';
import { defaultConfig } from './presets';
import type { NodeConfig, NodeKind, SimEdge, SimNode, Topology } from './types';

/* A crashed, restarting or cut thing does nothing until it recovers. */

const node = (
  id: string,
  kind: NodeKind,
  patch: Partial<NodeConfig> = {},
): SimNode => ({
  id,
  kind,
  label: id,
  x: 0,
  y: 0,
  config: { ...defaultConfig(kind), ...patch },
});
const edge = (
  id: string,
  from: string,
  to: string,
  extra: Partial<SimEdge> = {},
): SimEdge => ({
  id,
  from,
  to,
  weight: 1,
  ...extra,
});
const step = (eng: Engine, totalMs: number, dt = 10): void => {
  for (let t = 0; t < totalMs; t += dt) eng.advance(dt);
};

describe('BS-06 a restart or crash kills what the node held', () => {
  it('a short restart fails the requests in service instead of finishing them late', () => {
    const eng = new Engine(
      {
        nodes: [
          node('c', 'client', { rps: 100, timeoutMs: 0, retries: 0 }),
          node('svc', 'service', {
            capacity: 16,
            serviceMs: 300,
            serviceCv: 0,
            queueLimit: 32,
          }),
        ],
        edges: [edge('e1', 'c', 'svc')],
      },
      1313,
    );
    step(eng, 50);
    eng.updateNodeConfig('c', { rps: 0 });
    expect(eng.snapshot().nodes['svc']!.inFlight).toBeGreaterThan(0);
    eng.injectFailure('svc', 'restart', { downMs: 100 });
    step(eng, 500);
    expect(eng.snapshot().nodes['svc']!.totalCompleted).toBe(0);
  });

  it('a db crash fails its queued requests, so healing does not resurrect them', () => {
    const eng = new Engine(
      {
        nodes: [
          node('c', 'client', { rps: 200, timeoutMs: 0, retries: 0 }),
          node('db', 'db', {
            capacity: 1,
            serviceMs: 100,
            serviceCv: 0,
            queueLimit: 50,
          }),
        ],
        edges: [edge('e1', 'c', 'db')],
      },
      1414,
    );
    step(eng, 50);
    eng.updateNodeConfig('c', { rps: 0 });
    expect(eng.snapshot().nodes['db']!.queued).toBeGreaterThan(0);
    eng.injectFailure('db', 'crash');
    expect(eng.snapshot().nodes['db']!.queued).toBe(0);
    step(eng, 20);
    eng.clearFailure('db');
    step(eng, 2000);
    expect(eng.snapshot().nodes['db']!.totalCompleted).toBe(0);
  });
});

describe('BS-07 a crashed worker or a cut queue edge stops the pull', () => {
  const base = (): Topology => ({
    nodes: [
      node('c', 'client', { rps: 100, timeoutMs: 2000 }),
      node('q', 'queue', { queueLimit: 5000 }),
      node('w', 'worker', { capacity: 8, serviceMs: 20, serviceCv: 0 }),
      node('db', 'db', {
        capacity: 16,
        serviceMs: 10,
        serviceCv: 0,
        lockMs: 0,
        readFraction: 1,
      }),
    ],
    edges: [edge('c->q', 'c', 'q'), edge('q->w', 'q', 'w'), edge('w->db', 'w', 'db')],
  });

  it('a crashed worker leaves jobs buffered in the queue', () => {
    const eng = new Engine(
      {
        ...base(),
        faults: [{ atMs: 2000, action: 'inject', nodeId: 'w', kind: 'crash' }],
      },
      1,
    );
    step(eng, 2000, 100);
    const before = eng.snapshot().nodes['w']!.totalCompleted;
    step(eng, 5000, 100);
    const snap = eng.snapshot();
    expect(snap.nodes['w']!.totalCompleted).toBe(before);
    expect(snap.nodes['q']!.queued).toBeGreaterThan(400);
  });

  it('a cut queue to worker edge stops the worker pulling', () => {
    const eng = new Engine(
      { ...base(), faults: [{ atMs: 2000, action: 'cut', edgeId: 'q->w' }] },
      1,
    );
    // Jobs already in service when the edge is cut finish; nothing new starts.
    step(eng, 2200, 100);
    const before = eng.snapshot().nodes['w']!.totalCompleted;
    step(eng, 5000, 100);
    const snap = eng.snapshot();
    expect(snap.edgeState['q->w']).toBe('cut');
    expect(snap.nodes['w']!.totalCompleted).toBe(before);
    expect(snap.nodes['q']!.queued).toBeGreaterThan(400);
  });

  it('the worker picks the queue back up once healed', () => {
    const eng = new Engine(base(), 1);
    step(eng, 1000, 100);
    eng.injectFailure('w', 'crash');
    step(eng, 2000, 100);
    expect(eng.snapshot().nodes['q']!.queued).toBeGreaterThan(100);
    eng.clearFailure('w');
    eng.updateNodeConfig('c', { rps: 0 });
    step(eng, 5000, 100);
    expect(eng.snapshot().nodes['q']!.queued).toBe(0);
  });
});

describe('BS-12 a crashed autoscaler or cron does nothing', () => {
  it('a crashed autoscaler holds its target', () => {
    const eng = new Engine(
      {
        nodes: [
          node('c', 'client', { rps: 200, timeoutMs: 1000 }),
          node('svc', 'service', {
            capacity: 2,
            instances: 1,
            serviceMs: 40,
            serviceCv: 0,
          }),
          node('as', 'autoscaler', {
            targetUtil: 0.5,
            minCapacity: 1,
            maxCapacity: 6,
            cooldownMs: 500,
            warmupMs: 200,
            scaleStepPct: 1.0,
          }),
        ],
        edges: [edge('e1', 'c', 'svc'), edge('ec', 'as', 'svc', { control: true })],
      },
      12,
    );
    const start = eng.scaleOf('svc');
    eng.injectFailure('as', 'crash');
    step(eng, 3000, 50);
    expect(eng.scaleOf('svc')).toBe(start);
  });

  it('a crashed cron emits no jobs', () => {
    const eng = new Engine(
      {
        nodes: [
          node('cr', 'cron', { intervalMs: 1000, batchSize: 1 }),
          node('svc', 'service', { capacity: 16, serviceMs: 10, serviceCv: 0 }),
        ],
        edges: [edge('e1', 'cr', 'svc')],
      },
      12,
    );
    eng.injectFailure('cr', 'crash');
    step(eng, 2150, 50);
    expect(eng.snapshot().nodes['svc']!.totalCompleted).toBe(0);
  });
});

describe('BS-H10 an overdue timeout beats a reply that landed during a pause', () => {
  it('fails the call with timeout instead of swallowing it', () => {
    const eng = new Engine(
      {
        nodes: [
          node('client', 'client', { rps: 100, timeoutMs: 0, retries: 0 }),
          node('caller', 'service', {
            capacity: 4,
            queueLimit: 4,
            serviceMs: 0,
            serviceCv: 0,
            timeoutMs: 40,
            retries: 0,
          }),
          node('down', 'service', {
            capacity: 4,
            queueLimit: 4,
            serviceMs: 80,
            serviceCv: 0,
          }),
        ],
        edges: [edge('e1', 'client', 'caller'), edge('e2', 'caller', 'down')],
      },
      1,
    );
    eng.startOpLog({ follow: 'all' });
    while (eng.now < 200 && (eng.snapshot().nodes['down']?.inFlight ?? 0) === 0)
      eng.advance(1);
    eng.updateNodeConfig('client', { rps: 0 });
    eng.injectFailure('caller', 'pause', { pauseMs: 200 });
    step(eng, 250, 5);
    const okCount = Array.from(eng.readOpLog()!.outcome).filter(
      (o) => o === OUTCOME_OK,
    ).length;
    expect(okCount).toBe(0);
    expect(eng.snapshot().failuresByReason.timeout).toBeGreaterThan(0);
  });
});
