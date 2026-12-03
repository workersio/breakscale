import type { Question, Ref } from './types';
import {
  DEADLINE_MS,
  LONG_DEADLINE_MS,
  TRIES,
  startDesign,
  withDurableLedger,
  withLedger,
  withSlowProvider,
} from './paymentSystem.designs';

/* ------------------------------------------------------------------ *
 * "Design a payment system" (the pay-in side), the question and five steps.
 *
 * Every claim below is checked against the engine in paymentSystem.test.ts,
 * at several seeds. Copy never states a result: each `{name}` hole is a
 * reading taken when the step ticks. The engine's rule that a timeout
 * cancels nothing (work a caller gave up on still happens at the far end) is
 * the engine's own, and is named as such, never as how real providers behave.
 * ------------------------------------------------------------------ */

const HELLO_PAYMENT: Ref = {
  text: 'Hello Interview: Payment system',
  href: 'https://www.hellointerview.com/learn/system-design/problem-breakdowns/payment-system',
};
const PRAGMATIC: Ref = {
  text: 'Pragmatic Engineer: Designing a payment system',
  href: 'https://newsletter.pragmaticengineer.com/p/designing-a-payment-system',
};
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
const BYTEBYTEGO_RECON: Ref = {
  text: 'ByteByteGo: Payment reconciliation',
  href: 'https://blog.bytebytego.com/p/payment-reconciliation',
};

export const PAYMENT_SYSTEM: Question = {
  id: 'payment-system',
  name: 'Design a payment system',
  blurb:
    'A payment call can fail in a way that hides whether it worked. Watch why that makes retrying dangerous.',
  intro: {
    title: 'The question',
    does: [
      'A merchant starts a charge, and a customer pays by card.',
      'The merchant can check if a payment is pending, done or failed.',
      'Pay-in only: refunds, pay-outs, subscriptions and fraud checks are left out.',
    ],
    how: {
      by: { text: 'Hello Interview', href: HELLO_PAYMENT.href },
      lines: [
        'No transaction data may be lost, even during failures. Hello Interview calls this durability and auditability: you can always show what happened to every payment.',
        'Money must stay correct even though the outside payment networks answer slowly, or not at all.',
        'It must scale to the peak load the interviewer states. Only the outline of that page is free, so we use it for requirements and scale only.',
      ],
    },
    quoted: [
      {
        by: 'Hello Interview assumes',
        say: 'about 10,000 transactions a second at peak.',
        ref: { text: 'Hello Interview', href: HELLO_PAYMENT.href },
      },
      {
        by: "The Pragmatic Engineer's free excerpt of the ByteByteGo Volume 2 payment chapter assumes",
        say: 'about 1 million transactions a day, or 10 a second. It says the challenge is correctness, not throughput.',
        ref: { text: 'Pragmatic Engineer excerpt', href: PRAGMATIC.href },
      },
    ],
    headline: 'About 10,000 payments a second at peak',
    method:
      "Divide a day's payments by 86,400 seconds. The sources differ 1,000 times, so say which you assume.",
    framing: {
      say: 'This path teaches how systems behave when busy or when a part you do not own misbehaves.',
      ref: HELLO_PAYMENT,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'slow-provider',
      name: 'Slow provider',
      banner:
        'The provider (PSP) is the outside company that charges cards. Checkout waits for it. Watch what slowness does.',
      setup: withSlowProvider,
      predict: {
        ask: 'The provider gets six times slower. What do customers feel?',
        choices: [
          'Nothing, checkout hides it',
          'Long waits, some give up',
          'Checkout stops completely',
        ],
        answer: 1,
      },
      act: {
        label: 'Run the checkout',
        change: { kind: 'config', node: 'client', patch: {} },
      },
      watch: [
        {
          when: [
            { probe: { of: 'p99' }, atLeast: 600 },
            { probe: { of: 'failing' }, atLeast: 0.03 },
          ],
          holdMs: 1000,
        },
      ],
      figs: [
        { probe: { of: 'p99' }, label: 'slowest checkouts (99 in 100)' },
        { probe: { of: 'failing' }, label: 'customers giving up' },
        { probe: { of: 'goodput' }, label: 'payments finished a second' },
      ],
      facts: {
        p99: { probe: { of: 'p99' }, as: 'ms' },
        failing: { probe: { of: 'failing' }, as: 'pct', peak: true },
      },
      why: '99 in 100 checkouts finished within {p99}, and at worst {failing} of customers gave up.',
      interviewers: {
        ask: 'What if a service you do not own gets slow?',
        hint: 'Each waiting call holds one of your own slots. Decide how long you will wait.',
      },
      whatIf: {
        label: 'Slow it even more',
        node: 'psp',
        fault: 'slow',
        opts: { factor: 10 },
        watch: [{ when: [{ probe: { of: 'failing' }, atLeast: 0.9 }], holdMs: 2000 }],
        figs: [
          { probe: { of: 'failing' }, label: 'customers giving up' },
          { probe: { of: 'goodput' }, label: 'payments finished a second' },
        ],
        facts: { failing: { probe: { of: 'failing' }, as: 'pct' } },
        say: '{failing} of checkouts failed. A provider that is too slow looks just like one that is down.',
      },
    },
    {
      id: 'deadline',
      name: 'Stop waiting',
      banner:
        'A timeout is a deadline. If the provider is late, checkout stops waiting and reports a failure. Set one.',
      predict: {
        ask: `With a ${DEADLINE_MS} ms deadline, do fewer fail?`,
        choices: ['Yes, fewer fail', 'More fail, good calls get cut', 'The same'],
        answer: 1,
      },
      act: {
        label: `Set a ${DEADLINE_MS} ms deadline`,
        change: { kind: 'config', node: 'checkout', patch: { timeoutMs: DEADLINE_MS } },
      },
      watch: [
        {
          when: [
            {
              probe: { of: 'setting', node: 'checkout', field: 'timeoutMs' },
              atLeast: 1,
            },
            { probe: { of: 'failing' }, atLeast: 0.25 },
          ],
          holdMs: 4000,
        },
      ],
      figs: [
        { probe: { of: 'p99' }, label: 'slowest checkouts (99 in 100)' },
        { probe: { of: 'failing' }, label: 'checkouts failing' },
        { probe: { of: 'goodput' }, label: 'payments finished a second' },
      ],
      facts: {
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'Checkout stopped waiting and {failing} of checkouts failed, more than when it waited.',
      interviewers: {
        ask: 'How do you pick the timeout?',
        hint: "Above the provider's normal slow times, below what a customer will wait.",
      },
      whatIf: {
        label: 'Make the deadline longer',
        node: 'checkout',
        patch: { timeoutMs: LONG_DEADLINE_MS },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'checkout', field: 'timeoutMs' },
                atLeast: LONG_DEADLINE_MS,
              },
              { probe: { of: 'failing' }, below: 0.3 },
            ],
            holdMs: 4000,
          },
        ],
        figs: [
          { probe: { of: 'failing' }, label: 'checkouts failing' },
          { probe: { of: 'goodput' }, label: 'payments finished a second' },
        ],
        facts: { failing: { probe: { of: 'failing' }, as: 'pct' } },
        say: '{failing} failed. A deadline just above the slow time lets most calls finish.',
      },
    },
    {
      id: 'retry',
      name: 'Try again',
      banner:
        'A timeout cancels nothing here, so the provider may still charge the card. Retrying can then charge twice.',
      predict: {
        ask: `Checkout retries up to ${TRIES} times. Does anyone get charged twice?`,
        choices: [
          'No, a timeout means it failed',
          'Yes, some customers',
          'Only if the provider crashes',
        ],
        answer: 1,
      },
      act: {
        label: `Retry up to ${TRIES} more times`,
        change: { kind: 'config', node: 'checkout', patch: { retries: TRIES } },
      },
      watch: [
        {
          when: [
            {
              probe: { of: 'setting', node: 'checkout', field: 'retries' },
              atLeast: TRIES,
            },
            { probe: { of: 'failing' }, atLeast: 0.4 },
            { probe: { of: 'doubleCharges' }, atLeast: 50 },
          ],
          holdMs: 1500,
        },
      ],
      figs: [
        { probe: { of: 'doubleCharges' }, label: 'recent payments charged twice' },
        { probe: { of: 'failing' }, label: 'checkouts failing' },
        { probe: { of: 'p99' }, label: 'slowest checkouts (99 in 100)' },
      ],
      facts: {
        doubleCharges: { probe: { of: 'doubleCharges' }, as: 'count' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: '{doubleCharges} recent payments were charged twice, and retries added load, leaving {failing} failing.',
      interviewers: {
        ask: 'Why not just never retry?',
        hint: 'Retries are how a client recovers from not knowing. Make them safe, not gone.',
      },
      whatIf: {
        label: 'Stop retrying',
        node: 'checkout',
        patch: { retries: 0 },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'checkout', field: 'retries' },
                below: 1,
              },
              { probe: { of: 'failing' }, atLeast: 0.2 },
              { probe: { of: 'doubleCharges' }, below: 1 },
            ],
            holdMs: 1000,
          },
        ],
        figs: [
          { probe: { of: 'doubleCharges' }, label: 'recent payments charged twice' },
          { probe: { of: 'failing' }, label: 'checkouts failing' },
        ],
        facts: {
          doubleCharges: { probe: { of: 'doubleCharges' }, as: 'count' },
          failing: { probe: { of: 'failing' }, as: 'pct' },
        },
        say: '{doubleCharges} charged twice, but {failing} still failed. No retries means no repeats, only errors.',
      },
    },
    {
      id: 'keys',
      name: 'Add a key',
      banner:
        'An idempotency key labels one payment, the same on every retry. A repeat gets the saved result, not a second charge.',
      predict: {
        ask: 'Keys on, retries kept. What happens to double charges?',
        choices: ['They fall, not to zero', 'They go to zero', 'They get worse'],
        answer: 1,
      },
      act: {
        label: 'Turn keys on at the provider',
        change: { kind: 'config', node: 'psp', patch: { idempotencyKeys: 1 } },
      },
      watch: [
        {
          when: [
            {
              probe: { of: 'setting', node: 'psp', field: 'idempotencyKeys' },
              atLeast: 1,
            },
            { probe: { of: 'failing' }, atLeast: 0.3 },
            { probe: { of: 'doubleCharges' }, below: 1 },
          ],
          holdMs: 1000,
        },
      ],
      figs: [
        { probe: { of: 'doubleCharges' }, label: 'recent payments charged twice' },
        { probe: { of: 'failing' }, label: 'checkouts failing' },
      ],
      facts: {
        doubleCharges: { probe: { of: 'doubleCharges' }, as: 'count' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: '{doubleCharges} charged twice, while {failing} still failed. Keys fix duplicate money, not slowness.',
      interviewers: {
        ask: 'Where does the key come from, and how long is it kept?',
        hint: 'The client makes it, the server stores it with the first result. Stripe keeps keys at least 24 hours.',
      },
      whatIf: {
        label: 'Provider ignores keys',
        node: 'psp',
        patch: { idempotencyKeys: 0 },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'psp', field: 'idempotencyKeys' },
                below: 1,
              },
              { probe: { of: 'failing' }, atLeast: 0.3 },
              { probe: { of: 'doubleCharges' }, atLeast: 50 },
            ],
            holdMs: 1000,
          },
        ],
        figs: [
          { probe: { of: 'doubleCharges' }, label: 'recent payments charged twice' },
          { probe: { of: 'failing' }, label: 'checkouts failing' },
        ],
        facts: { doubleCharges: { probe: { of: 'doubleCharges' }, as: 'count' } },
        say: 'Without keys, {doubleCharges} double charges came back.',
      },
    },
    {
      id: 'ledger',
      name: 'Save to disk',
      banner:
        'A ledger is the permanent record of every payment. If it keeps one only in memory, a restart can erase it.',
      predict: {
        ask: 'The ledger restarts. Are confirmed payments lost?',
        choices: ['Never', 'Only if it confirms before saving', 'Always'],
        answer: 1,
      },
      act: {
        label: 'Add a batching ledger',
        change: { kind: 'build', build: withLedger },
      },
      watch: [
        {
          when: [
            { probe: { of: 'fault', node: 'ledger', kind: 'restart' }, atLeast: 1 },
          ],
        },
        {
          when: [
            { probe: { of: 'fault', node: 'ledger', kind: 'restart' }, below: 1 },
            { probe: { of: 'lostInLastCrash', node: 'ledger' }, atLeast: 1 },
          ],
        },
      ],
      figs: [
        {
          probe: { of: 'lostInLastCrash', node: 'ledger' },
          label: 'confirmed payments lost',
        },
        { probe: { of: 'failing' }, label: 'checkouts failing' },
        {
          probe: { of: 'fault', node: 'ledger', kind: 'restart' },
          label: 'ledger restarting',
        },
      ],
      facts: {
        lost: { probe: { of: 'lostInLastCrash', node: 'ledger' }, as: 'count' },
      },
      why: 'The restart lost {lost} payments that checkout had confirmed. The ledger said saved before writing to disk.',
      interviewers: {
        ask: 'How do you find a payment the provider has but your ledger lacks?',
        hint: 'That is reconciliation: a job that compares both lists and flags the gaps.',
      },
      whatIf: {
        label: 'Write to disk first',
        node: 'ledger',
        patch: { flushEveryMs: 0 },
        watch: [
          {
            when: [
              { probe: { of: 'fault', node: 'ledger', kind: 'restart' }, below: 1 },
            ],
          },
          {
            when: [
              { probe: { of: 'fault', node: 'ledger', kind: 'restart' }, atLeast: 1 },
            ],
          },
          {
            when: [
              { probe: { of: 'fault', node: 'ledger', kind: 'restart' }, below: 1 },
              { probe: { of: 'lostInLastCrash', node: 'ledger' }, below: 1 },
            ],
          },
        ],
        figs: [
          {
            probe: { of: 'lostInLastCrash', node: 'ledger' },
            label: 'confirmed payments lost',
          },
          {
            probe: { of: 'fault', node: 'ledger', kind: 'restart' },
            label: 'ledger restarting',
          },
        ],
        facts: {
          lost: { probe: { of: 'lostInLastCrash', node: 'ledger' }, as: 'count' },
        },
        say: 'Lost entries fell to {lost}. Writing to disk before saying saved leaves nothing to lose.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Checkout waits briefly, retries with a key, and the ledger writes to disk first. The ledger restarts as it runs.',
      setup: withDurableLedger,
      watch: [
        {
          when: [
            { probe: { of: 'fault', node: 'ledger', kind: 'restart' }, atLeast: 1 },
          ],
        },
        {
          when: [
            { probe: { of: 'fault', node: 'ledger', kind: 'restart' }, below: 1 },
            { probe: { of: 'goodput' }, atLeast: 60 },
          ],
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'goodput' }, label: 'payments finished a second' },
        { probe: { of: 'failing' }, label: 'checkouts failing' },
        { probe: { of: 'doubleCharges' }, label: 'recent payments charged twice' },
      ],
      facts: {
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
        doubleCharges: { probe: { of: 'doubleCharges' }, as: 'count' },
      },
      why: '{goodputRps} payments a second finish, {failing} of checkouts fail, {doubleCharges} charged twice. The ledger lost nothing in its restart.',
      wrapUp: {
        cannotShow: [
          {
            say: "Reconciliation is the nightly job that compares the provider's settlement file, your payment records and the ledger, then fixes or escalates differences. The simulator shows the gap (a charge with no ledger entry) but has no comparison job.",
            ref: BYTEBYTEGO_RECON,
          },
          {
            say: 'Double-entry bookkeeping records every payment as a debit in one account and a credit in another, summing to zero. Breakscale stores writes, not accounts.',
            ref: PRAGMATIC,
          },
          {
            say: 'Providers may answer "pending" and notify you later (3D Secure, manual review), and you can poll for the result. The engine has no provider callbacks, so every call here is a request and a reply.',
            ref: PRAGMATIC,
          },
          {
            say: '"Exactly once" is not a property the simulator provides. The excerpt frames it as retries (at least once) plus idempotency, so repeated work has no extra effect. The simulator shows that pair working, not a delivery guarantee.',
            ref: PRAGMATIC,
          },
          {
            say: 'Stripe says retries should wait longer each time, with some randomness so clients do not all retry together. The simulator has retries and a timeout only, with no backoff or jitter.',
            ref: STRIPE_IDEMPOTENCY,
          },
          {
            say: 'A retry queue and dead letter queue for payments that keep failing, hosted payment pages, card data handling (PCI), web status codes such as 429 and 409, and a count of customers charged who saw a failure are not modelled or not measured here.',
            ref: STRIPE_ERRORS,
          },
        ],
        reading: [
          {
            ref: STRIPE_IDEMPOTENCY,
            note: 'The primary source: keys, retries, backoff and jitter in one post.',
          },
          {
            ref: STRIPE_ERRORS,
            note: 'Treat a server error as unknown, reuse the key, and reconcile when the window ends.',
          },
          {
            ref: STRIPE_REFERENCE,
            note: 'The exact rules for keys, including how long they live.',
          },
          {
            ref: PRAGMATIC,
            note: 'A free excerpt of the Volume 2 chapter: the pay-in flow, retries, ledger and reconciliation. The book itself is paid.',
          },
          {
            ref: BYTEBYTEGO_RECON,
            note: 'A free post on the safety net that catches what the rest misses.',
          },
        ],
      },
    },
  ],
};
