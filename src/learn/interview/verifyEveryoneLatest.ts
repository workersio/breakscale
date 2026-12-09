import type { Question, Ref } from './types';
import { startTwoGuests, withCopies } from './verifyEveryoneLatest.designs';

/* ------------------------------------------------------------------ *
 * "Everyone sees the latest", the verification lesson on old reads.
 *
 * Two guests share the same records. With one database every read is the latest.
 * Read copies a moment behind it give one guest an older value than a write
 * already confirmed to the other, and the canvas marks the store that did.
 * Reading from the primary fixes it, and Prove it runs the real search.
 *
 * Every claim is asserted against the engine in verifyEveryoneLatest.test.ts
 * at seeds 1 to 5. Copy holds `{name}` holes read when a step ticks.
 * ------------------------------------------------------------------ */

const JEPSEN_LINEARIZABLE: Ref = {
  text: 'Jepsen: Linearizability',
  href: 'https://jepsen.io/consistency/models/linearizable',
};
const JEPSEN_RYW: Ref = {
  text: 'Jepsen: Read your writes',
  href: 'https://jepsen.io/consistency/models/read-your-writes',
};
const WIKI_LINEARIZABILITY: Ref = {
  text: 'Wikipedia: Linearizability',
  href: 'https://en.wikipedia.org/wiki/Linearizability',
};
const KLEPPMANN_CAP: Ref = {
  text: 'Kleppmann: Please stop calling databases CP or AP',
  href: 'https://martin.kleppmann.com/2015/05/11/please-stop-calling-databases-cp-or-ap.html',
};

const OLD_READS = { of: 'oldReads' } as const;
const FRESH_READS = { of: 'setting', node: 'db', field: 'freshReads' } as const;

export const VERIFY_EVERYONE_LATEST: Question = {
  id: 'verify-everyone-latest',
  course: 'verify',
  name: 'Everyone sees the latest',
  blurb:
    'Two guests share the same records. Copies that lag show one of them an old value, and no error.',
  start: startTwoGuests,
  steps: [
    {
      id: 'one-copy',
      name: 'One copy',
      banner:
        'Two guests share the same records. One database holds them, so every read is the latest.',
      watch: [
        {
          when: [
            { probe: { of: 'goodput' }, atLeast: 60 },
            { probe: OLD_READS, below: 1 },
          ],
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'goodput' }, label: 'requests finished a second' },
        { probe: OLD_READS, label: 'recent reads that were old' },
      ],
      facts: {
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        oldReads: { probe: OLD_READS, as: 'count' },
      },
      why: '{goodputRps} requests a second finish, and {oldReads} reads came back old.',
      interviewers: {
        ask: 'What does every read showing the latest write cost you?',
        hint: 'One copy cannot share the load. Every read and write waits at the same database.',
      },
    },
    {
      id: 'old-read',
      name: 'The race',
      banner:
        'Reads go to copies of the database, a moment behind it. Guest A saves a change, then Guest B reads.',
      predict: {
        ask: 'A change was confirmed. What does Guest B read?',
        choices: ['The change', 'The old value', 'An error'],
        answer: 1,
      },
      act: {
        label: 'Add read copies',
        change: { kind: 'build', build: withCopies },
      },
      watch: [{ when: [{ probe: OLD_READS, atLeast: 10 }], holdMs: 1500 }],
      figs: [{ probe: OLD_READS, label: 'recent reads that were old' }],
      facts: { oldReads: { probe: OLD_READS, as: 'count' } },
      why: '{oldReads} recent reads showed a value older than a change already confirmed. Nothing errored.',
      interviewers: {
        ask: 'How would you notice this in production?',
        hint: 'No error fires and no alarm trips. Only a check on the data itself can catch it.',
      },
    },
    {
      id: 'primary',
      name: 'Read the primary',
      banner: 'Only the primary has every confirmed change.',
      predict: {
        ask: 'Reads that must be fresh go to the primary. Old reads?',
        choices: ['Fewer, not none', 'None', 'No change'],
        answer: 1,
      },
      act: {
        label: 'Read from the primary',
        change: { kind: 'config', node: 'db', patch: { freshReads: 1 } },
      },
      watch: [
        {
          when: [
            { probe: FRESH_READS, atLeast: 1 },
            { probe: OLD_READS, below: 1 },
          ],
          holdMs: 1000,
        },
      ],
      figs: [{ probe: OLD_READS, label: 'recent reads that were old' }],
      facts: {
        oldReads: { probe: OLD_READS, as: 'count' },
        oldBefore: { probe: OLD_READS, as: 'count', before: true },
      },
      why: '{oldReads} old reads now, down from {oldBefore}. The primary has every confirmed change.',
      interviewers: {
        ask: 'Reading the primary costs load. How do you limit it?',
        hint: 'Send only reads that need a fresh value, such as your own just-saved change.',
      },
    },
    {
      id: 'prove',
      name: 'Prove it',
      banner: 'One quiet run proves little. Try crashes, slow parts and cut networks.',
      prove: {
        label: 'Try to break it',
        goal: { metric: 'nonLinearizable', max: 0 },
      },
      watch: [],
      figs: [],
      facts: {},
      why: '',
      interviewers: {
        ask: 'One clean run passed. Why is that not enough?',
        hint: 'A bug may only show after a crash, a slow part or a cut network, so test those on purpose.',
      },
    },
    {
      id: 'your-turn',
      name: 'Your turn',
      banner:
        'Now do it alone. Open the challenge "Everyone sees the latest", where the copies cannot be sped up.',
      watch: [
        {
          when: [
            { probe: { of: 'goodput' }, atLeast: 60 },
            { probe: OLD_READS, below: 1 },
          ],
          holdMs: 1500,
        },
      ],
      figs: [
        { probe: { of: 'goodput' }, label: 'requests finished a second' },
        { probe: OLD_READS, label: 'recent reads that were old' },
      ],
      facts: {
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        oldReads: { probe: OLD_READS, as: 'count' },
      },
      why: '{goodputRps} requests a second finish, and {oldReads} reads came back old.',
      wrapUp: {
        cannotShow: [
          {
            say: 'The primary knows which records the copies are behind on. A real system needs a version number or a token the client carries to know.',
            ref: JEPSEN_RYW,
          },
          {
            say: 'Two guests only. Real systems have many clients, and checking them all is far harder.',
            ref: JEPSEN_LINEARIZABLE,
          },
          {
            say: 'The cost shows up as load on the primary. Real systems also pay in latency when the primary is in another region.',
            ref: KLEPPMANN_CAP,
          },
        ],
        reading: [
          {
            ref: JEPSEN_LINEARIZABLE,
            note: 'What it means for every read to show the latest write.',
          },
          { ref: JEPSEN_RYW, note: 'The weaker promise: you see your own writes.' },
          {
            ref: WIKI_LINEARIZABILITY,
            note: 'The same idea, with the formal definition.',
          },
        ],
      },
    },
  ],
};
