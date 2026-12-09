/* ------------------------------------------------------------------
 * Linearizability of a register, from a log that says which write each
 * read observed.
 *
 * Every written value is unique (a write's value is its own rid) and a read
 * says which write it saw, 0 for the value the store started with. That is
 * the known-reads-from case of Gibbons and Korach (1997), and it needs no
 * search: group each write with the reads that saw it, give each group a
 * zone in time, and look for zones that cannot be ordered.
 *
 *   - A group's zone runs between the earliest answer and the latest
 *     invoke among its operations. When the earliest answer comes first the
 *     zone is forward (the value was already settled before its last read
 *     began), otherwise it is backward.
 *   - The history is linearizable exactly when no read saw a write that had
 *     not begun, no two forward zones overlap and no backward zone sits
 *     inside a forward one.
 *
 * An operation precedes another when it answered strictly before the other
 * was invoked; operations that touch at one instant are concurrent, so a
 * tie never reports a violation.
 *
 * A write that no attempt of reached a store never happened. A write that
 * did (or may have) reach one and was never answered, or failed, is
 * indefinite: it took effect only if some read saw it, and then it counts
 * as answering at +infinity. One nobody saw is dropped.
 * ------------------------------------------------------------------ */

import { OUTCOME_OK, type OpLog, type NonLinearizable } from './oplog';

/** One operation on one register. */
export interface RegOp {
  /** A write's own value; a read's call id. */
  id: number;
  write: boolean;
  /** Invoke time. */
  start: number;
  /** Answer time; ignored for an indefinite write. */
  end: number;
  /**
   * A write: 'ok' it was confirmed, 'indefinite' it may or may not have
   * happened, 'failed' it never reached a store.
   */
  fate: 'ok' | 'indefinite' | 'failed';
  /** A read: the write it observed, 0 for the initial value. */
  saw: number;
  /**
   * A write: where the store itself ordered it, when that is known. Only used
   * to say which of two values that cannot be ordered was the older one.
   */
  rank?: number;
}

/** Why a register's history has no order. */
export interface RegWitness {
  /** The read that got a value it could not have. */
  read: RegOp;
  /** The write it observed, when it names one that exists. */
  saw: RegOp | null;
  /**
   * An operation already answered before the read began, of a newer value:
   * a confirmed write, or another read that had already returned it. Null
   * when the read saw a write that never happened or had not begun.
   */
  missed: RegOp | null;
}

export interface RegResult {
  linearizable: boolean;
  witnesses: RegWitness[];
}

interface Cluster {
  write: RegOp | null;
  ops: RegOp[];
  /** Earliest answer and latest invoke. */
  minEnd: number;
  maxStart: number;
}

const INITIAL: RegOp = {
  id: 0,
  write: true,
  start: -Infinity,
  end: -Infinity,
  fate: 'ok',
  saw: 0,
};

function endOf(op: RegOp): number {
  return op.write && op.fate === 'indefinite' ? Infinity : op.end;
}

/** Check one register's history. Witnesses are in no particular order. */
export function checkRegister(ops: readonly RegOp[]): RegResult {
  const writes = new Map<number, RegOp>();
  for (const op of ops) if (op.write && !writes.has(op.id)) writes.set(op.id, op);

  const witnesses: RegWitness[] = [];
  // Reads of each write that is kept, by its id; 0 is the initial value.
  const reads = new Map<number, RegOp[]>();
  for (const op of ops) {
    if (op.write) continue;
    const w = op.saw === 0 ? INITIAL : writes.get(op.saw);
    if (w === undefined || w.fate === 'failed') {
      witnesses.push({ read: op, saw: w ?? null, missed: null });
      continue;
    }
    if (op.end < w.start) {
      witnesses.push({ read: op, saw: w, missed: null });
      continue;
    }
    const list = reads.get(op.saw);
    if (list === undefined) reads.set(op.saw, [op]);
    else list.push(op);
  }

  const clusters: Cluster[] = [];
  const add = (write: RegOp, rs: readonly RegOp[]) => {
    let minEnd = endOf(write);
    let maxStart = write.start;
    for (const r of rs) {
      if (r.end < minEnd) minEnd = r.end;
      if (r.start > maxStart) maxStart = r.start;
    }
    clusters.push({ write, ops: [write, ...rs], minEnd, maxStart });
  };
  add(INITIAL, reads.get(0) ?? []);
  for (const w of writes.values()) {
    if (w.fate === 'failed') continue;
    const rs = reads.get(w.id);
    // An indefinite write nobody saw did not happen.
    if (w.fate === 'indefinite' && rs === undefined) continue;
    add(w, rs ?? []);
  }

  const forward = clusters
    .filter((c) => c.minEnd < c.maxStart)
    .sort((a, b) => a.minEnd - b.minEnd);
  const backward = clusters.filter((c) => !(c.minEnd < c.maxStart));

  // Forward zones [minEnd, maxStart]. Two overlap when each starts before
  // the other ends; sorted by start, only the furthest-reaching earlier one
  // needs asking.
  const reach: number[] = []; // index of the furthest-reaching zone so far
  let best = -1;
  for (let i = 0; i < forward.length; i++) {
    if (best >= 0 && forward[best].maxStart > forward[i].minEnd) {
      witnesses.push(witnessOf(forward[best], forward[i]));
    }
    if (best < 0 || forward[i].maxStart > forward[best].maxStart) best = i;
    reach.push(best);
  }

  // A backward zone [maxStart, minEnd] inside a forward one: some forward
  // zone begins before it and ends after it.
  for (const b of backward) {
    let lo = 0;
    let hi = forward.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (forward[mid].minEnd < b.maxStart) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) continue;
    const f = forward[reach[lo - 1]];
    if (f.maxStart > b.minEnd) witnesses.push(witnessOf(f, b));
  }

  return { linearizable: witnesses.length === 0, witnesses };
}

/**
 * For two groups that cannot be ordered, the older value's read that began
 * after something of the newer value had already answered: a confirmed
 * write if there is one, else a read that had already returned it. Older is
 * the write the store itself ordered first when the log says, else the one
 * invoked first; when that choice leaves no such read, the other one is
 * tried. Some choice always has one: the earlier-invoked write cannot start
 * after anything of the later one finished, so what pins its group's latest
 * invoke is one of its reads.
 */
function witnessOf(a: Cluster, b: Cluster): RegWitness {
  const key = (c: Cluster) => c.write?.rank ?? c.write?.start ?? 0;
  const byStore: [Cluster, Cluster] = key(a) <= key(b) ? [a, b] : [b, a];
  const byInvoke: [Cluster, Cluster] =
    (a.write?.start ?? 0) <= (b.write?.start ?? 0) ? [a, b] : [b, a];
  for (const [older, newer] of [byStore, byInvoke]) {
    const found = missedBy(older, newer);
    if (found !== null) return found;
  }
  // Not reached by a history the engine can write; name some read anyway.
  const lone = [...a.ops, ...b.ops].find((o) => !o.write) ?? a.ops[0];
  return { read: lone, saw: null, missed: null };
}

function missedBy(older: Cluster, newer: Cluster): RegWitness | null {
  let read: RegOp | null = null;
  for (const op of older.ops) {
    if (!op.write && (read === null || op.start > read.start)) read = op;
  }
  if (read === null) return null;
  let missed: RegOp | null = null;
  const w = newer.write;
  if (w !== null && w.fate === 'ok' && w.end < read.start) {
    missed = w;
  } else {
    for (const op of newer.ops) {
      if (op !== w && op.end < read.start && (missed === null || op.end < missed.end)) {
        missed = op;
      }
    }
  }
  if (missed === null) return null;
  return { read, saw: older.write === INITIAL ? null : older.write, missed };
}

/* ---------------- the check over an operation log ---------------- */

/** The most violations kept, as the other checks do. */
const MAX_VIOLATIONS = 200;

export interface LinearizabilityResult {
  violations: NonLinearizable[];
  /** Reads sent in the window that were not linearizable. */
  count: number;
  /** Reads sent in the window that the check could place. */
  checked: number;
  truncated: boolean;
}

/**
 * Whether the reads and writes of every key of every store whose reads
 * trail its writes could have happened one at a time, in an order that
 * respects who finished before whom. Violations are reads sent in
 * `[fromMs, toMs)`; the whole log is used to decide them.
 *
 * A call that applied at a store was answered, or was not: an unanswered or
 * failed write may still have happened, and counts if a read saw it. A read
 * that was not answered tells nothing and is left out; so is one that was
 * served twice with different answers, since the client heard only one.
 */
export function checkLinearizable(
  log: OpLog,
  fromMs: number,
  toMs: number,
): LinearizabilityResult {
  const a = log.accesses;
  const nReq = log.invokeMs.length;
  interface Row {
    op: RegOp;
    servedMs: number;
    ambiguous: boolean;
  }
  // A retried or duplicated call rolls read or write afresh at each store, so
  // one call can show up as both. The client asked for one thing and heard one
  // answer; with no way to tell which, its reads are left out and its write
  // stays as one that may or may not have happened.
  const wrote = new Set<number>();
  const readIds = new Set<number>();
  for (let i = 0; i < a.rid.length; i++) {
    (a.write[i] === 1 ? wrote : readIds).add(a.rid[i]);
  }
  const registers = new Map<number, { node: number; key: number; rows: Row[] }>();
  const readRows = new Map<string, Row>();
  for (let i = 0; i < a.rid.length; i++) {
    const r = a.rid[i] - log.ridBase;
    if (r < 0 || r >= nReq || log.client[r] < 0) continue;
    const ok = log.outcome[r] === OUTCOME_OK;
    const write = a.write[i] === 1;
    if (!write && !ok) continue;
    const mixed = wrote.has(a.rid[i]) && readIds.has(a.rid[i]);
    if (mixed && !write) continue;
    const slot = a.node[i] * 4294967296 + a.key[i];
    let reg = registers.get(slot);
    if (reg === undefined) {
      reg = { node: a.node[i], key: a.key[i], rows: [] };
      registers.set(slot, reg);
    }
    const seen = `${slot}:${a.rid[i]}`;
    if (write) {
      // The same call applied twice is one write with one value.
      if (reg.rows.some((x) => x.op.write && x.op.id === a.rid[i])) continue;
      reg.rows.push({
        op: {
          id: a.rid[i],
          write: true,
          start: log.invokeMs[r],
          end: ok && !mixed ? log.answeredMs[r] : Infinity,
          fate: ok && !mixed ? 'ok' : 'indefinite',
          saw: a.rid[i],
          rank: a.t[i],
        },
        servedMs: a.t[i],
        ambiguous: false,
      });
      continue;
    }
    const before = readRows.get(seen);
    if (before !== undefined) {
      if (before.op.saw !== a.saw[i]) before.ambiguous = true;
      continue;
    }
    const row: Row = {
      op: {
        id: a.rid[i],
        write: false,
        start: log.invokeMs[r],
        end: log.answeredMs[r],
        fate: 'ok',
        saw: a.saw[i],
      },
      servedMs: a.t[i],
      ambiguous: false,
    };
    readRows.set(seen, row);
    reg.rows.push(row);
  }

  const bad = new Map<number, NonLinearizable>();
  let checked = 0;
  for (const reg of registers.values()) {
    const rows = reg.rows.filter((x) => !x.ambiguous);
    const served = new Map<number, number>();
    for (const x of rows) if (!x.op.write) served.set(x.op.id, x.servedMs);
    const result = checkRegister(rows.map((x) => x.op));
    for (const x of rows) {
      if (!x.op.write && x.op.start >= fromMs && x.op.start < toMs) checked++;
    }
    if (result.linearizable) continue;
    for (const w of result.witnesses) {
      const read = w.read;
      if (!(read.start >= fromMs && read.start < toMs) || bad.has(read.id)) continue;
      const clientOf = (rid: number) => log.names[log.client[rid - log.ridBase]] ?? '';
      bad.set(read.id, {
        check: 'linearizable',
        rid: read.id,
        clientId: clientOf(read.id),
        key: reg.key,
        invokedMs: read.start,
        nodeId: log.names[reg.node],
        readMs: served.get(read.id) ?? read.start,
        answeredMs: read.end,
        sawRid: read.saw,
        missed:
          w.missed === null
            ? null
            : {
                rid: w.missed.id,
                clientId: clientOf(w.missed.id),
                answeredMs: endOf(w.missed),
                write: w.missed.write,
              },
      });
    }
  }
  const violations = [...bad.values()].sort((x, y) => x.rid - y.rid);
  return {
    violations: violations.slice(0, MAX_VIOLATIONS),
    count: bad.size,
    checked,
    truncated: log.truncated,
  };
}
