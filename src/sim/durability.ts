import { MinHeap } from './heap';

/* ------------------------------------------------------------------ *
 * Writes a store has said are saved that are not on its disk yet.
 *
 * A database or replica set with `flushEveryMs` above 0 answers once a
 * write applies and has it on disk `flushEveryMs` later. That is the
 * longest a periodic flush (Redis's appendfsync everysec, Postgres with
 * synchronous_commit off) can leave a write in memory, so a crash at any
 * moment loses the most the setting can, and the loss does not depend on
 * where a round-numbered crash happens to fall against a flush clock.
 *
 * Nothing here draws a random number or schedules an event. A write is on
 * disk once the clock has passed its time, and that is settled whenever
 * the engine next looks: at the store's next write, when it goes down, and
 * when a tally or a log is read. So a run with the setting plays exactly as
 * one without it, apart from what a crash then loses.
 * ------------------------------------------------------------------ */

const INITIAL = 64;

interface PendingWrite<T> {
  time: number;
  seq: number;
  rid: number;
  copy: number;
  tag: T | null;
}

/**
 * The writes one store holds in memory, ordered by flush deadline. `T` is whatever the
 * engine needs back when a write lands or is lost: the tally that counted it.
 */
export class UnflushedWrites<T> {
  private due: Float64Array = new Float64Array(INITIAL);
  private rid: Int32Array = new Int32Array(INITIAL);
  /** The op log's number for the write, or -1. */
  private copy: Int32Array = new Int32Array(INITIAL);
  private tag: (T | null)[] = [];
  private head = 0;
  private tail = 0;
  // Fixed intervals give increasing deadlines, so keep the allocation-free
  // FIFO path. Only writes that overtake its tail need the heap.
  private earlierDeadlines: MinHeap<PendingWrite<T>> | null = null;
  private nextSeq = 0;

  /** Writes held, the ones already due included until the next settle. */
  get size(): number {
    return this.tail - this.head + (this.earlierDeadlines?.size ?? 0);
  }

  /** A write applied now and on disk at `dueMs`. */
  push(dueMs: number, rid: number, copy: number, tag: T | null): void {
    if (this.tail > this.head && dueMs < this.due[this.tail - 1]) {
      const earlier = (this.earlierDeadlines ??= new MinHeap());
      earlier.push({ time: dueMs, seq: this.nextSeq++, rid, copy, tag });
      return;
    }
    if (this.tail === this.due.length) this.makeRoom();
    const i = this.tail++;
    this.due[i] = dueMs;
    this.rid[i] = rid;
    this.copy[i] = copy;
    this.tag[i] = tag;
  }

  /** Hand every write due by `now` to `land` and forget it. */
  settle(
    now: number,
    land: (dueMs: number, rid: number, copy: number, tag: T | null) => void,
  ): void {
    const earlier = this.earlierDeadlines;
    let write = earlier?.peek();
    // Merge the due prefixes. At equal deadlines the FIFO write was
    // inserted first: an overtaking write is strictly earlier than its tail.
    while (this.head < this.tail && this.due[this.head] <= now) {
      const dueMs = this.due[this.head];
      while (write !== undefined && write.time < dueMs) {
        earlier?.pop();
        land(write.time, write.rid, write.copy, write.tag);
        write = earlier?.peek();
      }
      const i = this.head++;
      land(dueMs, this.rid[i], this.copy[i], this.tag[i]);
      this.tag[i] = null;
    }
    while (write !== undefined && write.time <= now) {
      earlier?.pop();
      land(write.time, write.rid, write.copy, write.tag);
      write = earlier?.peek();
    }
    if (earlier !== null && write === undefined) {
      this.earlierDeadlines = null;
      this.nextSeq = 0;
    }
    if (this.head === this.tail) this.head = this.tail = 0;
  }

  /** Writes not on disk at `now`. */
  pending(now: number): number {
    let n = 0;
    this.earlierDeadlines?.each((write) => {
      if (write.time > now) n++;
    });
    for (let i = this.head; i < this.tail; i++) if (this.due[i] > now) n++;
    return n;
  }

  /**
   * The store went down at `now`: what was due lands, the rest is lost.
   * Returns how many were lost. Empties the list.
   */
  crash(
    now: number,
    land: (dueMs: number, rid: number, copy: number, tag: T | null) => void,
    lose: (rid: number, copy: number, tag: T | null) => void,
  ): number {
    this.settle(now, land);
    const lost = this.size;
    this.earlierDeadlines?.each((write) => lose(write.rid, write.copy, write.tag));
    this.earlierDeadlines = null;
    this.nextSeq = 0;
    for (let i = this.head; i < this.tail; i++) {
      lose(this.rid[i], this.copy[i], this.tag[i]);
      this.tag[i] = null;
    }
    this.head = this.tail = 0;
    return lost;
  }

  /** Slide what is held to the front, or double the columns when full. */
  private makeRoom(): void {
    const n = this.tail - this.head;
    if (this.head > 0 && n * 2 <= this.due.length) {
      this.due.copyWithin(0, this.head, this.tail);
      this.rid.copyWithin(0, this.head, this.tail);
      this.copy.copyWithin(0, this.head, this.tail);
      for (let i = 0; i < n; i++) this.tag[i] = this.tag[this.head + i];
      this.tag.length = n;
    } else {
      const size = this.due.length * 2;
      const due = new Float64Array(size);
      const rid = new Int32Array(size);
      const copy = new Int32Array(size);
      due.set(this.due.subarray(this.head, this.tail));
      rid.set(this.rid.subarray(this.head, this.tail));
      copy.set(this.copy.subarray(this.head, this.tail));
      this.due = due;
      this.rid = rid;
      this.copy = copy;
      this.tag = this.tag.slice(this.head, this.tail);
    }
    this.head = 0;
    this.tail = n;
  }
}
