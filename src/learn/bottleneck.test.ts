import { describe, expect, it } from 'vitest';
import { Engine } from '../sim/engine';
import { PRESETS } from '../sim/presets';
import type {
  FailureKind,
  FailureOpts,
  NodeConfig,
  SimSnapshot,
  Topology,
} from '../sim/types';
import { formatCount, formatRateBare } from '../components/format';
import { FULL, findBottleneck, type Verdict } from './bottleneck';

/**
 * Every case drives the real engine, seed 1, so the sentence is checked
 * against the same numbers the canvas would be showing at that moment.
 */

function scaled(t: Topology, factor: number): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.kind === 'client' && n.config.rps !== undefined
        ? { ...n, config: { ...n.config, rps: n.config.rps * factor } }
        : n,
    ),
  };
}

function preset(id: string): Topology {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`no preset ${id}`);
  return p.topology;
}

function idOf(t: Topology, label: string): string {
  const n = t.nodes.find((x) => x.label === label);
  if (!n) throw new Error(`no node ${label}`);
  return n.id;
}

interface Run {
  topology: Topology;
  snapshot: SimSnapshot;
  verdict: Verdict;
}

function runFor(
  topology: Topology,
  seconds: number,
  fault?: { at: number; label: string; kind: FailureKind; opts?: FailureOpts },
): Run {
  const engine = new Engine(topology, 1);
  for (let s = 0; s < seconds; s += 1) {
    if (fault && s === fault.at) {
      engine.injectFailure(idOf(topology, fault.label), fault.kind, fault.opts);
    }
    for (let i = 0; i < 10; i += 1) engine.advance(100);
  }
  const snapshot = engine.snapshot();
  return { topology, snapshot, verdict: findBottleneck(topology, snapshot) };
}

function problemAt(run: Run): string {
  if (run.verdict.kind !== 'problem') {
    throw new Error(`expected a problem, got ${run.verdict.kind}: ${run.verdict.text}`);
  }
  return run.verdict.nodeId;
}

describe('findBottleneck', () => {
  it('finds nothing struggling in any example at its starting load', () => {
    const wrong: string[] = [];
    for (const p of PRESETS) {
      const engine = new Engine(p.topology, 1);
      for (let s = 1; s <= 20; s += 1) {
        for (let i = 0; i < 10; i += 1) engine.advance(100);
        if (s % 5 !== 0) continue;
        const v = findBottleneck(p.topology, engine.snapshot());
        if (v.kind === 'problem') wrong.push(`${p.id} at ${s}s: ${v.text}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it('says "its only slot" for a part with one slot, not "all 1 slots"', () => {
    const t = preset('single-server');
    const db = idOf(t, 'Database');
    const one: Topology = {
      ...t,
      nodes: t.nodes.map((n) =>
        n.id === db ? { ...n, config: { ...n.config, capacity: 1, instances: 1 } } : n,
      ),
    };
    const run = runFor(one, 10);
    expect(problemAt(run)).toBe(db);
    expect(run.verdict.text).toContain('Database: its only slot busy');
    expect(run.verdict.text).not.toContain('all 1 ');
  });

  it('names the database in the single server example at 270 a second', () => {
    const run = runFor(scaled(preset('single-server'), 5.4), 10);
    const db = idOf(run.topology, 'Database');
    expect(problemAt(run)).toBe(db);
    const s = run.snapshot.nodes[db];
    expect(run.verdict.text).toContain('Database: all 6 slots busy');
    // The line in the sentence is the snapshot's own number.
    expect(run.verdict.text).toContain(`${formatCount(s?.queued)} waiting in line`);
    expect(run.verdict.text).toMatch(
      /API Server is stuck behind it, with \d+ requests waiting on its calls\./,
    );
  });

  it('names the workers, not the queue, when async jobs pile up', () => {
    const run = runFor(scaled(preset('async-workers'), 3), 6);
    expect(problemAt(run)).toBe(idOf(run.topology, 'Workers'));
    expect(run.verdict.text).toMatch(
      /^Workers: all 10 slots taken, \d+ working and \d+ waiting on its calls, [\d,]+ waiting in Message Queue\./,
    );
    // Its slots are full only with held ones counted, so the sentence splits
    // them the way the box does rather than calling all ten busy.
    const s = run.snapshot.nodes[idOf(run.topology, 'Workers')];
    expect(run.verdict.text).toContain(
      `${formatCount(s?.inFlight)} working and ${formatCount(s?.waitingOnDownstream)} waiting on its calls`,
    );
    expect(run.verdict.text).toMatch(
      /Message Queue takes in \d+ a second but only \d+ a second get done, so the line keeps growing\.$/,
    );
  });

  it('blames the database, not the caller giving up on it, in a retry storm', () => {
    const run = runFor(scaled(preset('retry-storm'), 2), 10);
    expect(problemAt(run)).toBe(idOf(run.topology, 'Database'));
    expect(run.verdict.text).toMatch(
      /API Server is giving up on it, \d+ timeouts a second\./,
    );
  });

  /** Event-Driven at 120 a second, with Audit Log given room so it is not named first. */
  function eventsAt120(indexer: Partial<NodeConfig>, partitions = 4): Topology {
    const t = preset('event-driven');
    return {
      ...t,
      nodes: t.nodes.map((n) => {
        if (n.id === 'client') return { ...n, config: { ...n.config, rps: 120 } };
        if (n.id === 'audit') return { ...n, config: { ...n.config, capacity: 8 } };
        if (n.id === 'indexer') return { ...n, config: { ...n.config, ...indexer } };
        if (n.id === 'broker') return { ...n, config: { ...n.config, partitions } };
        return n;
      }),
    };
  }

  it('names the stream when its partitions hold a reader back, before anything expires', () => {
    for (const instances of [3, 12]) {
      const run = runFor(eventsAt120({ instances }), 30);
      expect(problemAt(run)).toBe('broker');
      expect(run.snapshot.nodes['broker']?.retentionDropRate ?? 0).toBe(0);
      expect(run.verdict.text).toMatch(
        /^Event Stream: all 4 partitions are busy delivering to Search Indexer, which is [\d,]+ messages behind\. Each partition hands Search Indexer one message at a time, so more instances of it will not help\. More partitions will\.$/,
      );
    }
    // With twice the partitions the same readers keep up.
    expect(runFor(eventsAt120({ instances: 3 }, 8), 30).verdict.text).not.toContain(
      'partitions are busy',
    );
  });

  it('names the reader, not the stream, when the reader is the one that is full', () => {
    const run = runFor(eventsAt120({ instances: 1, capacity: 2 }, 16), 30);
    expect(problemAt(run)).toBe('indexer');
  });

  it('leaves a stream alone while it drains a burst it can outpace', () => {
    // Twitter's celebrity tweet lands at 20s and fills all 8 partitions; by
    // 23s the fanout group delivers faster than tweets arrive and is catching up.
    const run = runFor(preset('twitter'), 23);
    const s = run.snapshot.nodes['firehose'];
    expect(s?.partitionsBusyByGroup?.[0]).toBeGreaterThan(FULL);
    expect(s?.consumerLagByGroup?.[0]).toBeGreaterThan(50);
    expect(run.verdict.kind).not.toBe('problem');
  });

  it('says a rate limiter refusing work is doing its job', () => {
    const run = runFor(scaled(preset('rate-limited-api'), 3), 10);
    expect(run.verdict.kind).toBe('on-purpose');
    expect(run.verdict.text).toMatch(
      /^Nothing is full\. Rate Limiter is turning away \d+ a second on purpose/,
    );
  });

  it('names the part behind an open breaker, not the breaker', () => {
    // At three times its load Payments API cannot keep up, so the breaker
    // keeps tripping, and while it is open Payments API is left idle. A
    // press in that window read "Nothing is full" while nearly every
    // request failed. Every press has to point at Payments API.
    const t = scaled(preset('circuit-breaker'), 3);
    const payments = idOf(t, 'Payments API');
    const breaker = idOf(t, 'Circuit Breaker');
    const engine = new Engine(t, 1);
    const elsewhere: string[] = [];
    let open = 0;
    for (let s = 1; s <= 40; s += 1) {
      for (let i = 0; i < 10; i += 1) engine.advance(100);
      if (s < 5) continue;
      const snapshot = engine.snapshot();
      const v = findBottleneck(t, snapshot);
      if (v.kind !== 'problem' || v.nodeId !== payments) {
        elsewhere.push(`${s}s ${v.kind}: ${v.text}`);
      }
      if (!v.text.includes('has stopped calling it')) continue;
      open += 1;
      // The rate in the sentence is the breaker's own number.
      const rejected = snapshot.nodes[breaker]?.rejectedRate;
      expect(v.text).toBe(
        `Payments API: it failed too many of the calls sent to it, so Circuit Breaker has stopped calling it for now. Circuit Breaker fails ${formatRateBare(rejected)} requests a second straight away, to give it room to recover.`,
      );
    }
    expect(elsewhere).toEqual([]);
    expect(open).toBeGreaterThan(10);
  });

  it('names an injected fault first, with what it caused', () => {
    const slowed = runFor(preset('single-server'), 8, {
      at: 3,
      label: 'Database',
      kind: 'slow',
      opts: { factor: 5 },
    });
    expect(problemAt(slowed)).toBe(idOf(slowed.topology, 'Database'));
    expect(slowed.verdict.text).toMatch(
      /^Database: you slowed it 5×\. Now all 6 slots busy/,
    );

    const crashed = runFor(preset('single-server'), 6, {
      at: 3,
      label: 'Database',
      kind: 'crash',
    });
    expect(crashed.verdict.text).toBe(
      'Database: you crashed it, so everything sent to it fails.',
    );
  });

  it('says a part that lost a machine is coping when it is', () => {
    const run = runFor(preset('load-balanced'), 8, {
      at: 3,
      label: 'API 1',
      kind: 'crash-instance',
    });
    expect(run.verdict.text).toBe(
      'API 1: you crashed one of its machines, and it is keeping up for now.',
    );
  });

  it('names the busiest part when healthy', () => {
    const run = runFor(preset('single-server'), 10);
    expect(run.verdict.kind).toBe('healthy');
    expect(run.verdict.text).toMatch(
      /^Nothing is struggling right now\. The busiest part is Database at \d+%\.$/,
    );
  });

  it('has nothing to judge with no traffic', () => {
    const t = preset('single-server');
    const snapshot = new Engine(t, 1).snapshot();
    expect(findBottleneck(t, snapshot).kind).toBe('idle');
  });

  it('never writes an em dash', () => {
    const run = runFor(scaled(preset('async-workers'), 4), 20);
    expect(run.verdict.text).not.toMatch(/—/);
  });
});
