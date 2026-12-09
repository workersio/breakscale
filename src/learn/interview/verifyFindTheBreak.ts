import {
  KEYS,
  RIGHT_PART,
  startDesign,
  withDuplicates,
} from './verifyFindTheBreak.designs';
import type { Question, Ref } from './types';

/* ------------------------------------------------------------------ *
 * "Find the break", the last lesson of the verification course.
 *
 * A design that looks healthy. The search breaks it, the break is played
 * on the canvas, one fix is made where the break points, and the search
 * runs again. Every claim is asserted in verifyFindTheBreak.test.ts at
 * seeds 1 to 5. Copy holds `{holes}` read from the run.
 * ------------------------------------------------------------------ */

const STRIPE_IDEMPOTENCY: Ref = {
  text: 'Stripe: Designing robust and predictable APIs with idempotency',
  href: 'https://stripe.com/blog/idempotency',
};

const GOAL = { metric: 'doubleCharges', max: 0 } as const;

export const VERIFY_FIND_THE_BREAK: Question = {
  id: 'verify-find-the-break',
  course: 'verify',
  name: 'Find the break',
  blurb:
    'A checkout that looks healthy. Let the search break it, then fix it where it points.',
  start: startDesign,
  steps: [
    {
      id: 'looks-fine',
      name: 'Looks fine',
      banner: 'Idempotency keys sit on the Checkout API. Every number is green.',
      watch: [{ when: [{ probe: { of: 'goodput' }, atLeast: 80 }], holdMs: 2000 }],
      figs: [
        { probe: { of: 'goodput' }, label: 'orders paid a second' },
        { probe: { of: 'doubleCharges' }, label: 'charged twice' },
      ],
      facts: {
        paid: { probe: { of: 'goodput' }, as: 'rate' },
        n: { probe: { of: 'doubleCharges' }, as: 'count' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: '{paid} orders paid a second, {failing} failing, {n} charged twice.',
    },
    {
      id: 'search',
      name: 'Prove it',
      banner: 'Green is not proof. Let the search try faults to break it.',
      predict: {
        ask: 'Keys are on. Can the search still break it?',
        choices: ['No, keys cover it', 'Yes, it finds a way', 'Only with a crash'],
        answer: 1,
      },
      prove: { label: 'Try to break it', goal: GOAL },
      watch: [],
      figs: [],
      facts: {},
      why: '',
    },
    {
      id: 'replay',
      name: 'Replay it',
      banner: 'Play the break it found, to see where it bites.',
      act: {
        label: 'Replay the break',
        change: { kind: 'build', build: withDuplicates },
      },
      watch: [{ when: [{ probe: { of: 'doubleCharges' }, atLeast: 2 }], holdMs: 1000 }],
      figs: [
        { probe: { of: 'doubleCharges' }, label: 'charged twice' },
        { probe: { of: 'failing' }, label: 'orders failing' },
      ],
      facts: {
        n: { probe: { of: 'doubleCharges' }, as: 'count', peak: true },
        failing: { probe: { of: 'failing' }, as: 'pct', peak: true },
      },
      why: '{n} customers were charged twice, and at worst {failing} of orders failed.',
      interviewers: {
        ask: 'Your retries are safe. How can a customer still pay twice?',
        hint: 'A copy can be delivered after the keys. Only the part that does the work can tell it has seen the order.',
      },
    },
    {
      id: 'fix',
      name: 'Fix it',
      banner: 'The copy reached Payments, which ignores keys. Put them there.',
      predict: {
        ask: 'Payments keeps keys now. Do the copies still charge?',
        choices: ['Yes, they still charge', 'No, they stop at zero', 'Only some stop'],
        answer: 1,
      },
      act: {
        label: 'Put keys on Payments',
        change: { kind: 'config', node: RIGHT_PART, patch: KEYS },
      },
      watch: [{ when: [{ probe: { of: 'doubleCharges' }, below: 1 }], holdMs: 1000 }],
      figs: [
        { probe: { of: 'doubleCharges' }, label: 'charged twice' },
        { probe: { of: 'failing' }, label: 'orders failing' },
      ],
      facts: {
        was: {
          probe: { of: 'doubleCharges' },
          as: 'count',
          before: true,
          carry: 'n',
        },
        n: { probe: { of: 'doubleCharges' }, as: 'count' },
      },
      why: 'Charged twice fell from {was} to {n}. The copies still arrive, and Payments ignores them.',
    },
    {
      id: 'prove-again',
      name: 'Prove it again',
      banner:
        'One fix means nothing until the search fails to break it. Then try the Charged twice challenge alone.',
      prove: { label: 'Try to break it', goal: GOAL },
      watch: [],
      figs: [],
      facts: {},
      why: '',
      wrapUp: {
        cannotShow: [
          {
            say: 'Here Payments sees every copy as the same order. A real client must send the same key each time.',
            ref: STRIPE_IDEMPOTENCY,
          },
        ],
        reading: [{ ref: STRIPE_IDEMPOTENCY, note: 'How keys stop a second charge.' }],
      },
    },
  ],
};
