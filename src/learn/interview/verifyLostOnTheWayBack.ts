import type { Question, Ref } from './types';
import {
  startDesign,
  withKeysAt,
  withLostAnswers,
  withoutFaults,
} from './verifyLostOnTheWayBack.designs';

/* ------------------------------------------------------------------ *
 * "Lost on the way back", the second lesson of Learn verification.
 *
 * Show before tell: the "Charged twice" mark lights on Payments first, the
 * measured line comes after. Every claim is checked against the engine in
 * verifyLostOnTheWayBack.test.ts at seeds 1 to 5, and no result number is
 * typed by hand: each `{hole}` is read from the run when the step ticks.
 * ------------------------------------------------------------------ */

const STRIPE_IDEMPOTENCY: Ref = {
  text: 'Stripe: Designing robust and predictable APIs with idempotency',
  href: 'https://stripe.com/blog/idempotency',
};
const STRIPE_ERRORS: Ref = {
  text: 'Stripe docs: Advanced error handling',
  href: 'https://docs.stripe.com/error-low-level',
};
const STRIPE_REFERENCE: Ref = {
  text: 'Stripe API reference: Idempotent requests',
  href: 'https://docs.stripe.com/api/idempotent_requests',
};
const AWS_RETRIES: Ref = {
  text: 'AWS Builders Library: Timeouts, retries and backoff with jitter',
  href: 'https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/',
};

const CHARGED_TWICE = { probe: { of: 'doubleCharges' }, as: 'count' } as const;
const FAILING = { probe: { of: 'failing' }, as: 'pct' } as const;
const FAILING_PEAK = { probe: { of: 'failing' }, as: 'pct', peak: true } as const;

export const VERIFY_LOST_ON_THE_WAY_BACK: Question = {
  id: 'verify-lost-on-the-way-back',
  course: 'verify',
  name: 'Lost on the way back',
  blurb: 'The charge went through, the answer got lost, and the retry charges again.',
  intro: {
    title: 'The bug',
    headline: 'The card is charged, the answer never arrives',
    does: [
      'A shop asks Payments to charge a card.',
      'If no answer comes back, the API asks again.',
    ],
    how: {
      by: { text: 'Stripe', href: STRIPE_IDEMPOTENCY.href },
      lines: [
        'Nobody may be charged twice, even when an answer is lost.',
        'Every order still has to get a clear answer.',
      ],
    },
    quoted: [],
    method: 'Test the retry, not the happy path. A retry is where money moves twice.',
    framing: {
      say: 'This path teaches how to break a design on purpose to find bugs tests miss.',
      ref: STRIPE_IDEMPOTENCY,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'works',
      name: 'It works',
      banner:
        'The shop sends orders, the API asks Payments to charge each card once. Watch it run.',
      watch: [
        {
          when: [
            { probe: { of: 'goodput' }, atLeast: 60 },
            { probe: { of: 'doubleCharges' }, below: 1 },
          ],
          holdMs: 1500,
        },
      ],
      figs: [
        { probe: { of: 'goodput' }, label: 'orders finished a second' },
        { probe: { of: 'failing' }, label: 'orders failing' },
        { probe: { of: 'doubleCharges' }, label: 'recent orders charged twice' },
      ],
      facts: {
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        failing: FAILING,
        doubleCharges: CHARGED_TWICE,
      },
      why: '{goodputRps} orders a second finish, {failing} fail, and {doubleCharges} are charged twice. Every test would pass.',
      interviewers: {
        ask: 'How do you know a payment path is correct?',
        hint: 'Healthy runs prove little. Check what happens when a call fails halfway.',
      },
    },
    {
      id: 'cut',
      name: 'Lose the answer',
      banner:
        'The connection back from Payments drops every answer for a moment. The charges still happen.',
      predict: {
        ask: 'Payments charges, but its answer is lost. What happens next?',
        choices: [
          'The retry charges it again',
          'The charge is undone',
          'The order just fails',
        ],
        answer: 0,
      },
      act: {
        label: 'Cut the way back',
        change: { kind: 'build', build: withLostAnswers },
      },
      watch: [{ when: [{ probe: { of: 'doubleCharges' }, atLeast: 20 }] }],
      figs: [
        { probe: { of: 'doubleCharges' }, label: 'recent orders charged twice' },
        { probe: { of: 'failing' }, label: 'orders failing' },
        { probe: { of: 'goodput' }, label: 'orders finished a second' },
      ],
      facts: { doubleCharges: CHARGED_TWICE, failing: FAILING_PEAK },
      why: '{doubleCharges} recent orders were charged twice, yet at worst only {failing} failed. The API heard nothing, so it asked again.',
      interviewers: {
        ask: 'A call times out. Did it happen?',
        hint: 'You cannot tell. A timeout means the answer did not arrive, not that the work did not happen.',
      },
      whatIf: {
        label: 'Try keys on the API instead',
        node: 'api',
        patch: { idempotencyKeys: 1 },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'api', field: 'idempotencyKeys' },
                atLeast: 1,
              },
              { probe: { of: 'doubleCharges' }, atLeast: 20 },
            ],
            holdMs: 4500,
          },
        ],
        figs: [
          { probe: { of: 'doubleCharges' }, label: 'recent orders charged twice' },
        ],
        facts: { doubleCharges: CHARGED_TWICE },
        say: '{doubleCharges} still charged twice. The API sends the retry itself, so a key there never sees a repeat.',
      },
    },
    {
      id: 'keys',
      name: 'Keys at Payments',
      banner:
        'An idempotency key names one order, the same on every try. Payments answers a repeat with the first result.',
      predict: {
        ask: 'Keys at Payments, retries kept. What happens to double charges?',
        choices: ['They fall to zero', 'They fall, not to zero', 'No change'],
        answer: 0,
      },
      act: {
        label: 'Keys at Payments',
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
        { probe: { of: 'doubleCharges' }, label: 'recent orders charged twice' },
        { probe: { of: 'failing' }, label: 'orders failing' },
        { probe: { of: 'goodput' }, label: 'orders finished a second' },
      ],
      facts: { doubleCharges: CHARGED_TWICE, failing: FAILING_PEAK },
      why: '{doubleCharges} charged twice, and at worst {failing} of orders failed while answers were still lost. The retry now gets the first result back.',
      interviewers: {
        ask: 'Where must the idempotency check live?',
        hint: 'At the part that does the work, so it can spot the same order twice.',
      },
    },
    {
      id: 'prove',
      name: 'Prove it',
      banner:
        'One cut held up. Now let the search try crashes, slowness and cuts, in many orders.',
      setup: (t) => withKeysAt(withoutFaults(t), 'pay'),
      predict: {
        ask: 'Can any fault schedule charge someone twice now?',
        choices: ['Yes, one will', 'The search finds none'],
        answer: 1,
      },
      prove: {
        label: 'Try to break it',
        goal: { metric: 'doubleCharges', max: 0 },
      },
      watch: [],
      figs: [],
      facts: {},
      why: '',
      interviewers: {
        ask: 'How do you test a fix for a failure you cannot trigger by hand?',
        hint: 'Inject the faults on purpose, many schedules, and count the wrong outcomes.',
      },
    },
    {
      id: 'alone',
      name: 'Your turn',
      banner:
        'Now do it alone: open the challenge Lost on the way back and charge nobody twice.',
      setup: (t) => withKeysAt(withLostAnswers(t), 'pay'),
      watch: [
        {
          when: [{ probe: { of: 'doubleCharges' }, below: 1 }],
          holdMs: 4000,
        },
      ],
      figs: [
        { probe: { of: 'failing' }, label: 'orders failing' },
        { probe: { of: 'doubleCharges' }, label: 'recent orders charged twice' },
      ],
      facts: { failing: FAILING_PEAK, doubleCharges: CHARGED_TWICE },
      why: 'Answers kept getting lost, and at worst {failing} of orders failed, but {doubleCharges} were charged twice. Keys fix duplicates, not lost answers.',
      wrapUp: {
        cannotShow: [
          {
            say: 'Real providers keep a key for a limited time, such as 24 hours. Here a key is kept for the whole run.',
            ref: STRIPE_REFERENCE,
          },
          {
            say: 'Stripe says to reuse the same key on a retry. Here the API does that for you; the simulator has no client that picks keys.',
            ref: STRIPE_IDEMPOTENCY,
          },
          {
            say: 'Retries should wait longer each time, with some randomness. The simulator retries at once, with no backoff or jitter.',
            ref: AWS_RETRIES,
          },
          {
            say: 'A charge with no recorded outcome is settled later by reconciliation. The simulator has no such job.',
            ref: STRIPE_ERRORS,
          },
        ],
        reading: [
          {
            ref: STRIPE_IDEMPOTENCY,
            note: 'The primary source: keys, retries and why a lost answer is unavoidable.',
          },
          {
            ref: STRIPE_ERRORS,
            note: 'Treat a server error as unknown, and reuse the key.',
          },
          {
            ref: STRIPE_REFERENCE,
            note: 'The exact rules for keys, including how long they live.',
          },
          {
            ref: AWS_RETRIES,
            note: 'Why retries need a deadline, backoff and jitter.',
          },
        ],
      },
    },
  ],
};
