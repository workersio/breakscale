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
      'A merchant starts a charge for an amount.',
      'A customer pays by card, and the money is collected through a payment provider.',
      'The merchant can check a payment: is it pending, succeeded or failed?',
      'This path covers pay-in only: pay-outs, refunds, subscriptions, fraud checks and saved cards are left out.',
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
        say: 'about 1 million transactions a day, which is about 10 a second. It concludes the challenge is correctness, not throughput. It also says to store amounts as strings, not floating point numbers, to avoid rounding errors.',
        ref: { text: 'Pragmatic Engineer excerpt', href: PRAGMATIC.href },
      },
    ],
    method:
      'To get a rate, divide what happens in a day by 86,400, the seconds in a day. The two sources above differ by a factor of 1,000, so say which one you assume. Either way the hard part is not speed: it is never losing, or repeating, a payment.',
    framing: {
      say: 'This path teaches how systems behave when they get busy and when a part you do not own misbehaves. Hello Interview likewise sets pay-outs, refunds, subscriptions and fraud aside. Interview practice is a bonus.',
      ref: HELLO_PAYMENT,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'slow-provider',
      name: 'Your provider is not yours',
      banner:
        'A payment service provider (PSP) is the outside company that actually charges the card. Your checkout calls it and waits for the answer. Watch what happens to customers when it slows down.',
      setup: withSlowProvider,
      predict: {
        ask: 'The provider becomes six times slower. What do customers feel?',
        choices: [
          'Nothing, checkout hides it',
          'They wait much longer and some give up',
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
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'p99' }, label: 'slowest checkouts (99 in 100)' },
        { probe: { of: 'failing' }, label: 'customers giving up' },
        { probe: { of: 'goodput' }, label: 'payments finished a second' },
      ],
      facts: {
        p99: { probe: { of: 'p99' }, as: 'ms' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'When the provider slowed down, 99 in 100 checkouts finished within {p99}, and {failing} of customers gave up before an answer came.',
      interviewers: {
        ask: 'What happens to your service when a dependency you do not own gets slow?',
        hint: 'Every call you are waiting on holds one of your own slots, so a slow provider fills your service too. Decide how long you will wait.',
      },
      whatIf: {
        label: 'What if the provider slows even more?',
        node: 'psp',
        fault: 'slow',
        opts: { factor: 10 },
        watch: [{ when: [{ probe: { of: 'failing' }, atLeast: 0.9 }], holdMs: 2000 }],
        figs: [
          { probe: { of: 'failing' }, label: 'customers giving up' },
          { probe: { of: 'goodput' }, label: 'payments finished a second' },
        ],
        facts: { failing: { probe: { of: 'failing' }, as: 'pct' } },
        say: 'At that speed {failing} of checkouts failed. A provider that is too slow looks the same as one that is down.',
      },
    },
    {
      id: 'deadline',
      name: 'Stop waiting',
      banner:
        'A timeout is a deadline. If the provider has not answered by then, checkout stops waiting and reports a failure. Set one and compare.',
      predict: {
        ask: `With a ${DEADLINE_MS} ms deadline, do fewer checkouts fail?`,
        choices: [
          'Yes, fewer fail',
          'No, more fail, because calls that would have worked are cut off',
          'The same number fail',
        ],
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
      why: 'With a deadline, checkout stopped waiting and {failing} of checkouts failed. That is more than the share who gave up when checkout waited on the provider, as the step before showed.',
      interviewers: {
        ask: 'How do you pick the timeout?',
        hint: "Above the provider's normal slow times, below what a customer will wait.",
      },
      whatIf: {
        label: 'What if the deadline is longer?',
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
        say: "With the longer deadline, {failing} failed. A deadline just above the provider's slow time lets most calls finish.",
      },
    },
    {
      id: 'retry',
      name: 'Try again',
      banner:
        'A timeout does not mean the charge failed: in this simulator a timeout cancels nothing, so the provider can still finish the charge. If checkout then asks again (a retry), the customer can be charged twice.',
      predict: {
        ask: `Checkout retries each timed-out payment up to ${TRIES} more times. Does any customer get charged more than once?`,
        choices: [
          'No, a timeout means it did not happen',
          'Yes, some',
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
            { probe: { of: 'failing' }, atLeast: 0.5 },
          ],
          holdMs: 7000,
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
      why: 'Among recent payments, {doubleCharges} were charged more than once. Retrying a slow provider also left {failing} of checkouts failing, because the retries added load.',
      interviewers: {
        ask: 'Why not just never retry?',
        hint: 'Retries are how a client recovers from not knowing what happened. Make them safe rather than removing them.',
      },
      whatIf: {
        label: 'What if checkout stops retrying?',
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
            ],
            holdMs: 7000,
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
        say: 'With no retries, {doubleCharges} recent payments were charged twice, but {failing} of checkouts still failed. Not retrying removes the repeats and leaves the customer with an error.',
      },
    },
    {
      id: 'keys',
      name: 'Give each payment a key',
      banner:
        'An idempotency key is a unique label the client attaches to one payment, the same on every retry. The provider remembers keys it has finished and answers a repeat with the saved result.',
      predict: {
        ask: 'Turn keys on at the provider and keep the retries. What happens to double charges?',
        choices: ['They fall but not to zero', 'They go to zero', 'They get worse'],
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
          ],
          holdMs: 7000,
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
      why: 'With keys on, {doubleCharges} recent payments were charged twice, though the provider still received the same repeats. Failing stayed at {failing}, so keys fix duplicate money, not slowness.',
      interviewers: {
        ask: 'Where does the key come from and how long do you keep it?',
        hint: 'The client makes it (a random id, or derived from the order) and the server stores it with the first result. Stripe keeps keys at least 24 hours, rejects the same key with different parameters, and also saves error results. Here, a call whose key is still being worked on is refused so the caller can try again, and keys are forgotten after 65,536 newer requests where Stripe goes by time.',
      },
      whatIf: {
        label: 'What if the provider stops honouring keys?',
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
            ],
            holdMs: 7000,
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
      name: 'Write it down first',
      banner:
        'A ledger is the record of every payment, written once and kept. If it only holds a payment in memory and the machine restarts, the payment can vanish even though the card was charged.',
      predict: {
        ask: 'The ledger store restarts. Does it lose payments that were already confirmed?',
        choices: ['Never', 'Only if it answers before writing to disk', 'Always'],
        answer: 1,
      },
      act: {
        label: 'Add a ledger that saves in batches',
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
      why: 'The restart lost {lost} payments the provider had charged and checkout had confirmed. The ledger said "saved" first and wrote to disk only in batches.',
      interviewers: {
        ask: 'How would you find a payment the provider has but your ledger does not?',
        hint: 'That is reconciliation, a job that compares the two lists. In a real ledger each entry is a matched debit and credit that sum to zero.',
      },
      whatIf: {
        label: 'What if the ledger writes to disk before it answers?',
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
        say: 'Lost entries fell to {lost}. A ledger that is on disk before it says "saved" had nothing to lose in this restart.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Customers go to checkout, which waits a short time for the provider, tries again with a key so a repeat is never charged twice, and writes every payment to a ledger on disk before it says saved. The ledger restarts while it runs. Give it a few seconds.',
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
          holdMs: 3000,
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
      why: "Final numbers: {goodputRps} payments a second finish, {failing} of checkouts fail and {doubleCharges} recent payments were charged twice. The ledger writes to disk before it says saved, so its restart lost no confirmed payment, as the run's own check confirms.",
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
