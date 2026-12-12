import { KEYS, SLOW_PROVIDER, startDesign } from './verifyChargedTwice.designs';
import type { Question, Ref } from './types';

/* ------------------------------------------------------------------ *
 * "Charged twice", the first lesson of the verification course.
 *
 * Every claim is asserted in verifyChargedTwice.test.ts at seeds 1 to 5.
 * Copy holds `{holes}` read from the run; no result is typed by hand.
 * ------------------------------------------------------------------ */

const STRIPE_IDEMPOTENCY: Ref = {
  text: 'Stripe: Designing robust and predictable APIs with idempotency',
  href: 'https://stripe.com/blog/idempotency',
};

export const VERIFY_CHARGED_TWICE: Question = {
  id: 'verify-charged-twice',
  course: 'verify',
  name: 'Charged twice',
  blurb: 'A slow provider and a retry charge a card twice. Catch it, fix it, prove it.',
  start: startDesign,
  steps: [
    {
      id: 'works',
      name: 'It works',
      banner: 'A shop takes orders and charges cards. Nothing is wrong yet.',
      watch: [{ when: [{ probe: { of: 'goodput' }, atLeast: 80 }], holdMs: 2000 }],
      figs: [
        { probe: { of: 'goodput' }, label: 'orders paid a second' },
        { probe: { of: 'failing' }, label: 'orders failing' },
      ],
      facts: {
        paid: { probe: { of: 'goodput' }, as: 'rate' },
        n: { probe: { of: 'doubleCharges' }, as: 'count' },
      },
      why: '{paid} orders paid a second, and {n} charged twice.',
    },
    {
      id: 'break',
      name: 'Break it',
      banner:
        'Payments gets slower. The Checkout API waits a moment, then tries again.',
      predict: {
        ask: 'Payments slows down. Does anyone pay twice?',
        choices: [
          'No, a retry only helps',
          'Yes, some pay twice',
          'No, those orders fail',
        ],
        answer: 1,
      },
      act: {
        label: 'Slow Payments down',
        change: { kind: 'config', node: 'pay', patch: SLOW_PROVIDER },
      },
      watch: [{ when: [{ probe: { of: 'doubleCharges' }, atLeast: 3 }], holdMs: 1000 }],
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
        ask: 'A payment call times out. Is it safe to retry?',
        hint: 'A timeout does not say the work did not happen. Only the part doing the work can spot a repeat.',
      },
    },
    {
      id: 'fix',
      name: 'Fix it',
      banner:
        'Give each order a key. Payments charges a key once, however often it is sent.',
      predict: {
        ask: 'Payments remembers each order. Do the double charges stop?',
        choices: [
          'No, the retries still run',
          'Yes, they drop to zero',
          'Only some of them',
        ],
        answer: 1,
      },
      act: {
        label: 'Turn on idempotency keys',
        change: { kind: 'config', node: 'pay', patch: KEYS },
      },
      watch: [{ when: [{ probe: { of: 'doubleCharges' }, below: 1 }], holdMs: 1000 }],
      figs: [
        { probe: { of: 'doubleCharges' }, label: 'charged twice' },
        { probe: { of: 'failing' }, label: 'orders failing' },
      ],
      facts: {
        was: { probe: { of: 'doubleCharges' }, as: 'count', before: true, carry: 'n' },
        n: { probe: { of: 'doubleCharges' }, as: 'count' },
      },
      why: 'Charged twice fell from {was} to {n}. The retries still run.',
    },
    {
      id: 'prove',
      name: 'Prove it',
      banner:
        'One good run proves little. Let the search attack it. Then try the Charged twice challenge alone.',
      prove: {
        label: 'Try to break it',
        goal: { metric: 'doubleCharges', max: 0 },
      },
      watch: [],
      figs: [],
      facts: {},
      why: '',
      wrapUp: {
        cannotShow: [
          {
            say: 'Here Payments sees every retry as the same order. A real client must send the same key each time.',
            ref: STRIPE_IDEMPOTENCY,
          },
        ],
        reading: [{ ref: STRIPE_IDEMPOTENCY, note: 'How keys stop a second charge.' }],
      },
    },
  ],
};
