import type { Question, Ref } from './types';
import { FROM_PRIMARY, STORE, TRAIL, startDesign } from './verifyReadYourWrite.designs';

/* ------------------------------------------------------------------ *
 * "Read your own write", the sixth lesson of Learn verification.
 *
 * Show before tell: the "Old read" mark lights on the Replica Set first, the
 * measured line comes after. Every claim is checked against the engine in
 * verifyReadYourWrite.test.ts at seeds 1 to 5, and no result number is typed
 * by hand: each `{hole}` is read from the run when the step ticks.
 * ------------------------------------------------------------------ */

const VOGELS: Ref = {
  text: 'Werner Vogels: Eventually Consistent',
  href: 'https://www.allthingsdistributed.com/2008/12/eventually_consistent.html',
};
const POSTGRES_STANDBY: Ref = {
  text: 'PostgreSQL docs: Hot standby',
  href: 'https://www.postgresql.org/docs/current/hot-standby.html',
};

const OLD = { probe: { of: 'oldReads' }, as: 'count' } as const;
const OLD_FIG = {
  probe: { of: 'oldReads' },
  label: 'recent reads that showed an old value',
} as const;
const FAILING = { probe: { of: 'failing' }, as: 'pct' } as const;

export const VERIFY_READ_YOUR_WRITE: Question = {
  id: 'verify-read-your-write',
  course: 'verify',
  name: 'Read your own write',
  blurb: 'You save a change, look at it, and see the old value. Nothing failed.',
  intro: {
    title: 'The bug',
    headline: 'You save a change and your own page shows the old one',
    does: [
      'People save changes, then look at them.',
      'Reads go to copies of the data. Saves go to the primary.',
    ],
    how: {
      by: { text: 'Werner Vogels', href: VOGELS.href },
      lines: [
        'After a save is confirmed, the same person must read it back.',
        'A slow copy is fine. A confirmed save that vanishes is not.',
      ],
    },
    quoted: [],
    method: 'Test the read right after the write, not the calm average.',
    framing: {
      say: 'This path teaches how to break a design on purpose to find bugs tests miss.',
      ref: VOGELS,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'works',
      name: 'It works',
      banner: 'Reads go to three copies of the data. Saves go to the one primary.',
      ring: STORE,
      watch: [{ when: [{ probe: { of: 'goodput' }, atLeast: 250 }], holdMs: 1500 }],
      figs: [
        { probe: { of: 'goodput' }, label: 'requests finished a second' },
        { probe: { of: 'failing' }, label: 'requests failing' },
      ],
      facts: {
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        failing: FAILING,
      },
      why: '{goodputRps} requests a second finish and {failing} fail. Three copies share the reads.',
      interviewers: {
        ask: 'Why send reads to copies at all?',
        hint: 'Copies add read capacity. Writes still go to one primary, so they do not scale this way.',
      },
    },
    {
      id: 'trailing',
      name: 'Copies trail',
      banner:
        'A real copy hears about a save a moment late. Someone saves, then looks.',
      ring: STORE,
      predict: {
        ask: 'Right after saving, what do they read?',
        choices: ['Their new value', 'The old value', 'An error'],
        answer: 1,
      },
      act: {
        label: 'Let copies trail',
        change: { kind: 'config', node: STORE, patch: TRAIL },
      },
      watch: [{ when: [{ probe: { of: 'oldReads' }, atLeast: 5 }], holdMs: 1000 }],
      figs: [OLD_FIG, { probe: { of: 'failing' }, label: 'requests failing' }],
      facts: { oldReads: OLD, failing: FAILING },
      why: '{oldReads} recent reads showed a value older than a save already confirmed. {failing} of requests failed.',
      interviewers: {
        ask: 'A user saves a change and still sees the old page. Why?',
        hint: 'The read went to a copy that had not heard of the save yet. Nothing errored.',
      },
    },
    {
      id: 'primary',
      name: 'Read the primary',
      banner: 'Send a read to the primary while the copies are behind on that record.',
      ring: STORE,
      predict: {
        ask: 'Same load, reads fixed. How many old reads?',
        choices: ['None', 'Fewer', 'The same'],
        answer: 0,
      },
      act: {
        label: 'Read from the primary',
        change: { kind: 'config', node: STORE, patch: FROM_PRIMARY },
      },
      watch: [
        {
          when: [
            { probe: { of: 'setting', node: STORE, field: 'freshReads' }, atLeast: 1 },
            { probe: { of: 'oldReads' }, below: 1 },
          ],
          holdMs: 1000,
        },
      ],
      figs: [OLD_FIG, { probe: { of: 'p99' }, label: 'slowest 1 in 100 (ms)' }],
      facts: { oldReads: OLD, p99: { probe: { of: 'p99' }, as: 'ms' } },
      why: '{oldReads} old reads now. A record just saved is read from the primary, which has it. The slowest 1 in 100 takes {p99}.',
      interviewers: {
        ask: 'What does reading your own writes from the primary cost?',
        hint: 'More load on the primary, which also takes every write. It works while few reads need it.',
      },
    },
    {
      id: 'prove',
      name: 'Prove it',
      banner:
        'Now let the search crash, slow and cut parts. Then do the Read your own write challenge alone.',
      ring: STORE,
      predict: {
        ask: 'Can any fault schedule bring an old read back?',
        choices: ['Yes, one will', 'The search finds none'],
        answer: 1,
      },
      prove: {
        label: 'Try to break it',
        goal: { metric: 'staleReads', max: 0 },
      },
      watch: [],
      figs: [],
      facts: {},
      why: '',
      wrapUp: {
        cannotShow: [
          {
            say: 'Real systems track each person with a session or a version number. Here a read goes to the primary whenever the copies are behind on that record.',
            ref: VOGELS,
          },
          {
            say: 'A real standby streams a log and can fall far behind under load. The simulator trails every copy by one fixed amount.',
            ref: POSTGRES_STANDBY,
          },
          {
            say: 'Other readers can still see an older value than someone else was told. That is a stronger promise, taught in the next lesson.',
            ref: VOGELS,
          },
        ],
        reading: [
          {
            ref: VOGELS,
            note: 'Read your writes and other promises a store can make, in plain words.',
          },
          {
            ref: POSTGRES_STANDBY,
            note: 'How a standby copy trails the primary, and what a read on it can show.',
          },
        ],
      },
    },
  ],
};
