import { withDuplicates, startDesign } from './verifySentTwice.designs';
import type { Question, Ref } from './types';

/* ------------------------------------------------------------------ *
 * "Sent twice": the network repeats a request and the card is charged
 * again. Every claim is checked in verifySentTwice.test.ts at seeds 1 to 5.
 * Copy never states a result: each `{name}` hole is read when the step ticks.
 * ------------------------------------------------------------------ */

const STRIPE_IDEMPOTENCY: Ref = {
  text: 'Stripe: Designing robust and predictable APIs with idempotency',
  href: 'https://stripe.com/blog/idempotency',
};
const STRIPE_REFERENCE: Ref = {
  text: 'Stripe API reference: Idempotent requests',
  href: 'https://docs.stripe.com/api/idempotent_requests',
};
const AWS_BUILDERS: Ref = {
  text: 'Amazon Builders Library: Making retries safe with idempotent APIs',
  href: 'https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/',
};

const CHARGED = { probe: { of: 'doubleCharges' }, as: 'count' } as const;
const CHARGEDPEAK = {
  probe: { of: 'doubleCharges' },
  as: 'count',
  peak: true,
} as const;
const FAILING = { probe: { of: 'failing' }, as: 'pct' } as const;

export const VERIFY_SENT_TWICE: Question = {
  id: 'verify-sent-twice',
  course: 'verify',
  name: 'Sent twice',
  blurb: 'Nothing fails and nothing retries, yet cards are charged twice.',
  start: startDesign,
  steps: [
    {
      id: 'once',
      name: 'Charged once',
      banner:
        'Each order reaches Payments once and charges a card once. No timeout, no retry.',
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
        { probe: { of: 'goodput' }, label: 'orders finished a second' },
        { probe: { of: 'doubleCharges' }, label: 'recent payments charged twice' },
      ],
      facts: {
        rate: { probe: { of: 'goodput' }, as: 'rate' },
        charged: CHARGED,
      },
      why: '{rate} orders finished a second, and {charged} were charged twice.',
      interviewers: {
        ask: 'How can a payment be charged twice?',
        hint: 'A retry is one way. A message delivered twice is another, and needs no retry at all.',
      },
    },
    {
      id: 'repeat',
      name: 'Repeat some',
      banner:
        'The network between the API and Payments now repeats some requests. Nothing else changes.',
      ring: 'pay',
      predict: {
        ask: 'No retries, no errors. Are cards charged twice?',
        choices: ['No, nothing failed', 'Yes, some are', 'Only if Payments is slow'],
        answer: 1,
      },
      act: {
        label: 'Repeat some requests',
        change: { kind: 'build', build: withDuplicates },
      },
      watch: [
        {
          when: [
            { probe: { of: 'doubleCharges' }, atLeast: 5 },
            { probe: { of: 'goodput' }, atLeast: 80 },
          ],
          holdMs: 500,
        },
      ],
      figs: [
        { probe: { of: 'doubleCharges' }, label: 'recent payments charged twice' },
        { probe: { of: 'failing' }, label: 'orders failing' },
      ],
      facts: { charged: CHARGEDPEAK, failing: FAILING },
      why: 'At the peak, {charged} payments were charged twice and {failing} of orders failed. The network repeated them.',
      interviewers: {
        ask: 'The API sent each request once. Whose bug is it?',
        hint: 'Nobody sent it twice. At-least-once delivery is normal, so the receiver must be safe to repeat.',
      },
    },
    {
      id: 'keys',
      name: 'Add keys',
      banner:
        'An idempotency key names one order. Payments remembers it and ignores a second copy.',
      ring: 'pay',
      predict: {
        ask: 'Keys on at Payments. Do the copies still charge?',
        choices: [
          'Yes, the copies still run',
          'No, the copy is ignored',
          'Fewer, not none',
        ],
        answer: 1,
      },
      act: {
        label: 'Turn on keys at Payments',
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
        failing: FAILING,
      },
      why: 'Before keys, {was} were charged twice. Now {charged}, though the network still repeats, and {failing} of orders failed.',
      interviewers: {
        ask: 'Where does the key come from, and how long is it kept?',
        hint: 'The caller makes it once per order. The receiver stores it with the first result. Stripe keeps keys at least 24 hours.',
      },
    },
    {
      id: 'prove',
      name: 'Prove it',
      banner:
        'One clean run proves little. Let the search crash, cut and slow parts. Then do the Sent twice challenge alone.',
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
            say: 'Real services expire keys by time. Here a key is forgotten after many newer requests.',
            ref: STRIPE_REFERENCE,
          },
          {
            say: 'A real caller must make the key once per order. Here every copy already carries it.',
            ref: STRIPE_IDEMPOTENCY,
          },
          {
            say: 'Real keys also need storing safely, so a crash does not forget them.',
            ref: AWS_BUILDERS,
          },
        ],
        reading: [
          {
            ref: STRIPE_IDEMPOTENCY,
            note: 'How Stripe makes a charge safe to repeat.',
          },
          { ref: STRIPE_REFERENCE, note: 'The key header and how long it lasts.' },
          { ref: AWS_BUILDERS, note: 'Making retries safe, from the receiver side.' },
        ],
      },
    },
  ],
};
