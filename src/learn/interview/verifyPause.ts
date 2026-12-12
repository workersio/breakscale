import { startDesign, withPauses } from './verifyPause.designs';
import type { Question, Ref } from './types';

/* ------------------------------------------------------------------ *
 * "The pause that lies": a frozen Payments looks like a failed one to the
 * caller, which tries again, and both tries finish. Every claim is checked
 * in verifyPause.test.ts at seeds 1 to 5. Copy never states a result: each
 * `{name}` hole is read when the step ticks.
 * ------------------------------------------------------------------ */

const STRIPE_IDEMPOTENCY: Ref = {
  text: 'Stripe: Designing robust and predictable APIs with idempotency',
  href: 'https://stripe.com/blog/idempotency',
};
const AWS_TIMEOUTS: Ref = {
  text: 'Amazon Builders Library: Timeouts, retries and backoff with jitter',
  href: 'https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/',
};

const CHARGED = { probe: { of: 'doubleCharges' }, as: 'count' } as const;
const CHARGEDPEAK = {
  probe: { of: 'doubleCharges' },
  as: 'count',
  peak: true,
} as const;
const FAILING_PEAK = { probe: { of: 'failing' }, as: 'pct', peak: true } as const;

export const VERIFY_PAUSE: Question = {
  id: 'verify-pause',
  course: 'verify',
  name: 'The pause that lies',
  blurb: 'A frozen service looks failed. Its first try still finishes.',
  start: startDesign,
  steps: [
    {
      id: 'works',
      name: 'It works',
      banner:
        'A shop takes orders and charges cards. The API waits a moment for Payments, then tries again.',
      ring: 'pay',
      watch: [
        {
          when: [
            { probe: { of: 'goodput' }, atLeast: 80 },
            { probe: { of: 'doubleCharges' }, below: 1 },
          ],
          holdMs: 1500,
        },
      ],
      figs: [
        { probe: { of: 'goodput' }, label: 'orders paid a second' },
        { probe: { of: 'doubleCharges' }, label: 'recent payments charged twice' },
      ],
      facts: {
        rate: { probe: { of: 'goodput' }, as: 'rate' },
        charged: CHARGED,
      },
      why: '{rate} orders paid a second, and {charged} were charged twice.',
    },
    {
      id: 'pause',
      name: 'Freeze Payments',
      banner:
        'Payments now freezes for a second, now and then. It keeps its work and does none of it.',
      ring: 'pay',
      predict: {
        ask: 'Payments only freezes, nothing is lost. Do cards get charged twice?',
        choices: ['No, the work is kept', 'Yes, some are', 'No, those orders fail'],
        answer: 1,
      },
      act: {
        label: 'Freeze Payments now and then',
        change: { kind: 'build', build: withPauses },
      },
      watch: [{ when: [{ probe: { of: 'doubleCharges' }, atLeast: 5 }], holdMs: 500 }],
      figs: [
        { probe: { of: 'doubleCharges' }, label: 'recent payments charged twice' },
        { probe: { of: 'failing' }, label: 'orders failing' },
      ],
      facts: { charged: CHARGEDPEAK, failing: FAILING_PEAK },
      why: '{charged} payments were charged twice, and at worst {failing} of orders failed while it was frozen. The first try was frozen, not lost.',
      interviewers: {
        ask: 'A call timed out. Did the work happen?',
        hint: 'A timeout cannot say. The first try may be stuck, slow or finished. Make the retry safe.',
      },
    },
    {
      id: 'keys',
      name: 'Add keys',
      banner:
        'Give each order a key. Payments charges a key once, even when both tries finish.',
      ring: 'pay',
      predict: {
        ask: 'Keys on at Payments. Do the double charges stop?',
        choices: [
          'No, both tries still run',
          'Yes, the second is ignored',
          'Only some of them',
        ],
        answer: 1,
      },
      act: {
        label: 'Turn on idempotency keys',
        change: { kind: 'config', node: 'pay', patch: { idempotencyKeys: 1 } },
      },
      watch: [
        {
          when: [
            {
              probe: { of: 'setting', node: 'pay', field: 'idempotencyKeys' },
              atLeast: 1,
            },
            { probe: { of: 'doubleCharges' }, below: 1 },
          ],
          holdMs: 1000,
        },
      ],
      figs: [
        { probe: { of: 'doubleCharges' }, label: 'recent payments charged twice' },
        { probe: { of: 'failing' }, label: 'orders failing' },
      ],
      facts: {
        was: {
          probe: { of: 'doubleCharges' },
          as: 'count',
          before: true,
          carry: 'charged',
        },
        charged: CHARGED,
      },
      why: 'Charged twice fell from {was} to {charged}. Payments still freezes, and the retries still run.',
      interviewers: {
        ask: 'Why not just wait longer than the pause?',
        hint: 'The next pause is longer. A timeout guesses. A key makes the repeat harmless however long it takes.',
      },
    },
    {
      id: 'prove',
      name: 'Prove it',
      banner:
        'One good run proves little. Let the search freeze, crash and cut things. Then do the Charged twice challenge alone.',
      ring: 'pay',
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
            say: 'Here every retry carries the key of its order. A real caller must send the same key each time.',
            ref: STRIPE_IDEMPOTENCY,
          },
          {
            say: 'Real freezes are rarely this regular, and retries also add load. Real callers back off and add jitter.',
            ref: AWS_TIMEOUTS,
          },
        ],
        reading: [
          { ref: STRIPE_IDEMPOTENCY, note: 'How a key makes a retry safe.' },
          { ref: AWS_TIMEOUTS, note: 'What a timeout can and cannot tell you.' },
        ],
      },
    },
  ],
};
