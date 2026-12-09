import type { Question, Ref } from './types';
import {
  startDesign,
  withFlushFirst,
  withRestarts,
  withoutFaults,
} from './verifySavedThenGone.designs';

/* ------------------------------------------------------------------ *
 * "Saved, then gone", the fifth lesson of Learn verification.
 *
 * Show before tell: the "Lost" mark lights on Orders DB first, the measured
 * line comes after. Every claim is checked against the engine in
 * verifySavedThenGone.test.ts at seeds 1 to 5, and no result number is typed
 * by hand: each `{hole}` is read from the run when the step ticks.
 *
 * The watch conditions read `lostInLastCrash`, which the part itself reports,
 * so a step ticks without the host's op log. The figures and sentences read
 * `lostAcked`, the log's count, which is what the canvas mark draws.
 * ------------------------------------------------------------------ */

const POSTGRES_WAL: Ref = {
  text: 'PostgreSQL docs: Reliability and the write-ahead log',
  href: 'https://www.postgresql.org/docs/current/wal-reliability.html',
};
const POSTGRES_ASYNC: Ref = {
  text: 'PostgreSQL docs: Asynchronous commit',
  href: 'https://www.postgresql.org/docs/current/wal-async-commit.html',
};
const REDIS_PERSISTENCE: Ref = {
  text: 'Redis docs: Persistence',
  href: 'https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/',
};

const LOST = { probe: { of: 'lostAcked' }, as: 'count' } as const;
const FAILING_PEAK = { probe: { of: 'failing' }, as: 'pct', peak: true } as const;
const WAITING = {
  probe: { of: 'unsaved', node: 'orders' },
  as: 'count',
} as const;

export const VERIFY_SAVED_THEN_GONE: Question = {
  id: 'verify-saved-then-gone',
  course: 'verify',
  name: 'Saved, then gone',
  blurb: 'The store said saved, then restarted, and the order was never on disk.',
  intro: {
    title: 'The bug',
    headline: 'The shop is told saved, and the order is gone',
    does: [
      'A shop saves each order in Orders DB.',
      'Orders DB answers saved before the order is on disk.',
    ],
    how: {
      by: { text: 'PostgreSQL docs', href: POSTGRES_WAL.href },
      lines: [
        'An order the shop was told is saved must survive a restart.',
        'An error during a restart is fine. A silent loss is not.',
      ],
    },
    quoted: [],
    method: 'Test the restart, not the calm run. Loss shows up only when a part dies.',
    framing: {
      say: 'This path teaches how to break a design on purpose to find bugs tests miss.',
      ref: POSTGRES_WAL,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'works',
      name: 'It works',
      banner:
        'The shop saves orders in Orders DB. It says saved first, and writes to disk up to a second later.',
      ring: 'orders',
      watch: [
        {
          when: [
            { probe: { of: 'goodput' }, atLeast: 60 },
            { probe: { of: 'unsaved', node: 'orders' }, atLeast: 1 },
          ],
          holdMs: 1500,
        },
      ],
      figs: [
        { probe: { of: 'goodput' }, label: 'orders saved a second' },
        { probe: { of: 'unsaved', node: 'orders' }, label: 'saved, not on disk yet' },
        { probe: { of: 'failing' }, label: 'orders failing' },
      ],
      facts: {
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        waiting: WAITING,
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: '{goodputRps} orders a second are saved, {waiting} are still waiting for disk, and {failing} fail. Nothing looks wrong.',
      interviewers: {
        ask: 'When is a write really saved?',
        hint: 'When it is on disk. Answering first looks quick, and a crash loses what is still in memory.',
      },
    },
    {
      id: 'restart',
      name: 'Restart it',
      banner:
        'Orders DB restarts and is down for two seconds. Whatever is not on disk yet does not come back.',
      predict: {
        ask: 'Orders DB restarts. Which saved orders survive?',
        choices: ['All of them', 'Only those on disk', 'None of them'],
        answer: 1,
      },
      act: {
        label: 'Restart Orders DB',
        change: { kind: 'build', build: withRestarts },
      },
      watch: [
        {
          when: [{ probe: { of: 'lostInCrash', node: 'orders' }, atLeast: 20 }],
          holdMs: 1500,
        },
      ],
      figs: [
        { probe: { of: 'lostAcked' }, label: 'saved orders lost' },
        { probe: { of: 'unsaved', node: 'orders' }, label: 'saved, not on disk yet' },
        { probe: { of: 'failing' }, label: 'orders failing' },
      ],
      facts: { lost: LOST },
      why: '{lost} orders the shop was told were saved are gone, and the shop was never told.',
      interviewers: {
        ask: 'Your store answers before it writes to disk. What is the risk?',
        hint: 'A crash loses every write still in memory, and nobody sees an error.',
      },
    },
    {
      id: 'disk-first',
      name: 'Disk first',
      banner: 'Make Orders DB write each order to disk before it answers saved.',
      predict: {
        ask: 'Same restart, disk first. How many orders are lost?',
        choices: ['None', 'Fewer', 'The same'],
        answer: 0,
      },
      act: {
        label: 'Write to disk first',
        change: { kind: 'build', build: withFlushFirst },
      },
      watch: [
        {
          when: [
            { probe: { of: 'fault', node: 'orders', kind: 'restart' }, atLeast: 1 },
          ],
        },
        {
          when: [
            { probe: { of: 'fault', node: 'orders', kind: 'restart' }, below: 1 },
            { probe: { of: 'lostInCrash', node: 'orders' }, below: 1 },
          ],
          holdMs: 1500,
        },
      ],
      figs: [
        { probe: { of: 'lostAcked' }, label: 'saved orders lost' },
        { probe: { of: 'unsaved', node: 'orders' }, label: 'saved, not on disk yet' },
        { probe: { of: 'failing' }, label: 'orders failing' },
      ],
      facts: { lost: LOST, failing: FAILING_PEAK },
      why: 'The same restart lost {lost} saved orders. At worst {failing} of orders failed, all while Orders DB was down.',
      interviewers: {
        ask: 'Why not just write to disk every few milliseconds?',
        hint: 'A crash can land between two writes, so something is still lost. Answer only once it is on disk.',
      },
    },
    {
      id: 'prove',
      name: 'Prove it',
      banner:
        'One restart held. Now let the search crash, slow and cut parts. Then do the Saved, then gone challenge alone.',
      ring: 'orders',
      setup: withoutFaults,
      predict: {
        ask: 'Can any fault schedule lose a saved order now?',
        choices: ['Yes, one will', 'The search finds none'],
        answer: 1,
      },
      prove: {
        label: 'Try to break it',
        goal: { metric: 'lostAckedWrites', max: 0 },
      },
      watch: [],
      figs: [],
      facts: {},
      why: '',
      wrapUp: {
        cannotShow: [
          {
            say: 'On a real disk, waiting for the write costs time. The simulator does not charge it.',
            ref: POSTGRES_WAL,
          },
          {
            say: 'Real databases write a log first and sync it in groups, so many writes share one wait. Here each write is simply on disk or not.',
            ref: POSTGRES_WAL,
          },
          {
            say: 'Disks can also fail or corrupt data. The simulator loses only what was still in memory.',
            ref: REDIS_PERSISTENCE,
          },
        ],
        reading: [
          {
            ref: POSTGRES_WAL,
            note: 'Why a database writes a log to disk before it says committed.',
          },
          {
            ref: POSTGRES_ASYNC,
            note: 'Answering before the disk write, on purpose, and what a crash then costs.',
          },
          {
            ref: REDIS_PERSISTENCE,
            note: 'The trade between speed and safety, in a store you can set either way.',
          },
        ],
      },
    },
  ],
};
