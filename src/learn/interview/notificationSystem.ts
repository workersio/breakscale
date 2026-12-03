import type { Question, Ref } from './types';
import {
  CAMPAIGN_RPS,
  SENDERS_RPS,
  flakyEmail,
  sharedChannels,
  slowAnswers,
  splitChannels,
  startDesign,
  withCampaign,
  withKeys,
  withProvider,
  withQueue,
  withRetryQueue,
  withShedder,
  withSlowProvider,
} from './notificationSystem.designs';

/* ------------------------------------------------------------------ *
 * "Design a notification system", the question and seven steps.
 *
 * Every claim below is checked against the engine in
 * notificationSystem.test.ts, at several seeds. Copy never states a
 * result: each `{name}` hole is a reading taken when the step ticks.
 * ------------------------------------------------------------------ */

const HELLO_NOTIFY: Ref = {
  text: 'Hello Interview: Notification system',
  href: 'https://www.hellointerview.com/learn/system-design/problem-breakdowns/notification-system',
};
const COURSE_NOTES: Ref = {
  text: 'KodeKloud notes: one queue per channel',
  href: 'https://notes.kodekloud.com/docs/System-Design-for-Interview-Prep/Fan-Out-One-Event-Many-Readers/Notification-System-One-Queue-Per-Channel/page',
};
const AWS_RETRIES: Ref = {
  text: "AWS Builders' Library: Timeouts, retries and backoff with jitter",
  href: 'https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/',
};
const STRIPE_IDEM: Ref = {
  text: 'Stripe: Idempotency',
  href: 'https://stripe.com/blog/idempotency',
};
const LINKEDIN_ATC: Ref = {
  text: 'LinkedIn Engineering: Air Traffic Controller',
  href: 'https://www.linkedin.com/blog/engineering/messaging-notifications/air-traffic-controller-member-first-notifications-at-linkedin',
};
const HELLO_PREPARE: Ref = {
  text: 'Hello Interview: how to prepare',
  href: 'https://www.hellointerview.com/learn/system-design/in-a-hurry/introduction',
};

export const NOTIFICATION_SYSTEM: Question = {
  id: 'notification-system',
  name: 'Design a notification system',
  blurb:
    'Send through providers you do not control, and watch each piece earn its place.',
  intro: {
    title: 'The question',
    does: [
      'Send a push, email or text to a user.',
      'Send one campaign message to a whole group.',
      'Respect opt-outs and quiet hours.',
    ],
    headline: 'About 100 notifications a second, spiking to 5,000',
    how: {
      by: { text: 'Hello Interview', href: HELLO_NOTIFY.href },
      lines: [
        'Never drop a notification the system has accepted.',
        'A high-priority message still arrives within 5 seconds while a campaign is being sent.',
        'The system delivers at least once, so it has to stop duplicates itself.',
        'The KodeKloud course notes, linked at the end, also pick at-least-once, because they treat a duplicate as a smaller failure than a lost notification. The two sources agree on the choice. How you stop the duplicates is step five.',
        "Hello Interview's page is partly paywalled, so this path only relies on the parts anyone can read.",
      ],
    },
    quoted: [
      {
        by: 'Hello Interview assumes',
        say: '10 million notifications a day, about 100 a second.',
        ref: { text: 'Hello Interview', href: HELLO_NOTIFY.href },
      },
      {
        by: 'Hello Interview assumes',
        say: 'a 9am campaign sends 1 million notifications in 5 minutes, over 3,000 a second.',
        ref: { text: 'Hello Interview', href: HELLO_NOTIFY.href },
      },
    ],
    method:
      "Divide a day's total by 86,400 seconds to get a steady rate. Then design for the worst burst.",
    framing: {
      say: 'This path teaches how busy systems behave. Interview practice is a bonus.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'call-direct',
      name: 'Call the provider',
      banner:
        'A provider is a service that really delivers the message, like email or SMS. We call it and wait.',
      predict: {
        ask: 'The provider gets slow. What happens to senders?',
        choices: [
          'Nothing, they only talk to us',
          'They wait or fail too',
          "Only that provider's messages suffer",
        ],
        answer: 1,
      },
      act: {
        label: 'Add the provider',
        change: { kind: 'build', build: withProvider },
      },
      watch: [
        {
          when: [
            { probe: { of: 'arriving', node: 'provider' }, atLeast: 150 },
            { probe: { of: 'failing' }, below: 0.05 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'busy', node: 'notify' }, label: 'notify service busy' },
        { probe: { of: 'busy', node: 'provider' }, label: 'provider busy' },
        { probe: { of: 'failing' }, label: 'requests failing' },
        { probe: { of: 'goodput' }, label: 'answered a second' },
      ],
      facts: {
        svcBusy: { probe: { of: 'busy', node: 'notify' }, as: 'pct' },
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        offeredRps: { probe: { of: 'load' }, as: 'rate' },
      },
      why: 'Our service is {svcBusy} busy, though it does only a few milliseconds of work. Each call waits on the provider, so the provider sets the pace.',
      interviewers: {
        ask: 'Why not call the provider right in the request?',
        hint: 'Providers are slow and sometimes down, so a direct call shares their trouble with every sender. Put a queue in between.',
      },
      whatIf: {
        label: 'Slow the provider down',
        node: 'provider',
        fault: 'slow',
        opts: { factor: 8 },
        watch: [{ when: [{ probe: { of: 'failing' }, atLeast: 0.3 }], holdMs: 2000 }],
        figs: [
          { probe: { of: 'failing' }, label: 'requests failing' },
          { probe: { of: 'p99' }, label: 'slowest requests' },
          { probe: { of: 'goodput' }, label: 'answered a second' },
        ],
        facts: {
          failRate: { probe: { of: 'failing' }, as: 'pct', peak: true },
          p99: { probe: { of: 'p99' }, as: 'ms', peak: true },
        },
        say: 'With the provider slow, at worst {failRate} of requests failed, and 99 in 100 finished within {p99} at most. Senders felt a problem that was not theirs.',
      },
    },
    {
      id: 'queue',
      name: 'A queue',
      banner:
        'A queue is a waiting line for messages. Senders drop one off and leave. A worker calls the provider later.',
      setup: withSlowProvider,
      predict: {
        ask: 'Slow provider, but now a queue. What happens to senders?',
        choices: [
          'They are still slow',
          'They stay fast, the line grows',
          'The queue drops everything',
        ],
        answer: 1,
      },
      act: {
        label: 'Add a queue and a worker',
        change: { kind: 'build', build: withQueue },
      },
      watch: [
        {
          when: [
            { probe: { of: 'waiting', node: 'queue' }, atLeast: 150 },
            { probe: { of: 'failing' }, below: 0.02 },
          ],
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'waiting', node: 'queue' }, label: 'messages waiting in line' },
        { probe: { of: 'failing' }, label: 'requests failing' },
        { probe: { of: 'p99' }, label: 'slowest requests' },
        { probe: { of: 'busy', node: 'provider' }, label: 'provider busy' },
      ],
      facts: {
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        queuePeak: { probe: { of: 'waiting', node: 'queue' }, as: 'count', peak: true },
        providerBusy: { probe: { of: 'busy', node: 'provider' }, as: 'pct' },
      },
      why: '{goodputRps} answers a second still reached senders, while the provider, {providerBusy} busy, worked through the line. The line peaked at {queuePeak}, and it cannot grow forever.',
      interviewers: {
        ask: 'What if the line fills up?',
        hint: 'A full queue has to turn work away, so size it and watch its depth. Real systems also watch time in line to add workers.',
      },
      whatIf: {
        label: 'Slow the provider more',
        node: 'provider',
        fault: 'slow',
        opts: { factor: 3 },
        watch: [{ when: [{ probe: { of: 'waiting', node: 'queue' }, atLeast: 700 }] }],
        figs: [
          {
            probe: { of: 'waiting', node: 'queue' },
            label: 'messages waiting in line',
          },
          { probe: { of: 'failing' }, label: 'requests failing' },
          { probe: { of: 'p99' }, label: 'slowest requests' },
        ],
        facts: {
          queuePeak: {
            probe: { of: 'waiting', node: 'queue' },
            as: 'count',
            peak: true,
          },
          p99: { probe: { of: 'p99' }, as: 'ms', peak: true },
        },
        say: 'At its peak the line held {queuePeak}, yet 99 in 100 senders still got answers within {p99} at most, because they never waited on the provider.',
      },
    },
    {
      id: 'per-channel',
      name: 'Line per channel',
      banner:
        'Push, text and email use different providers. On a shared line, slow email holds up push. Split them.',
      setup: sharedChannels,
      predict: {
        ask: 'Only email is slow. On one shared line, what happens to push?',
        choices: ['They are unaffected', 'They wait too', 'They are lost'],
        answer: 1,
      },
      act: {
        label: 'Give each channel its own line',
        change: { kind: 'build', build: splitChannels },
      },
      watch: [
        {
          when: [
            { probe: { of: 'waiting', node: 'q-email' }, atLeast: 150 },
            { probe: { of: 'waiting', node: 'q-push' }, below: 10 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'waiting', node: 'q-push' }, label: 'push waiting' },
        { probe: { of: 'waiting', node: 'q-sms' }, label: 'text waiting' },
        { probe: { of: 'waiting', node: 'q-email' }, label: 'email waiting' },
        {
          probe: { of: 'served', node: 'prov-push' },
          label: 'push delivered a second',
        },
      ],
      facts: {
        pushWaiting: {
          probe: { of: 'waiting', node: 'q-push' },
          as: 'count',
          peak: true,
        },
        emailWaiting: {
          probe: { of: 'waiting', node: 'q-email' },
          as: 'count',
          peak: true,
        },
        pushServed: { probe: { of: 'served', node: 'prov-push' }, as: 'rate' },
        sharedWaiting: {
          probe: { of: 'waiting', node: 'queue' },
          as: 'count',
          before: true,
        },
      },
      why: '{sharedWaiting} messages waited on one shared line. With a line each, push never held more than {pushWaiting} while email peaked at {emailWaiting}. Push still delivered {pushServed} a second.',
      interviewers: {
        ask: 'Why a queue per channel, not one for everything?',
        hint: 'One slow message at the front blocks everything behind it. Channels also scale and fail separately. A common design, not a rule.',
      },
      whatIf: {
        label: 'Slow the email provider more',
        node: 'provider',
        fault: 'slow',
        opts: { factor: 3 },
        watch: [
          { when: [{ probe: { of: 'waiting', node: 'q-email' }, atLeast: 450 }] },
        ],
        figs: [
          { probe: { of: 'waiting', node: 'q-email' }, label: 'email waiting' },
          { probe: { of: 'waiting', node: 'q-push' }, label: 'push waiting' },
          {
            probe: { of: 'served', node: 'prov-push' },
            label: 'push delivered a second',
          },
        ],
        facts: {
          emailWaiting: {
            probe: { of: 'waiting', node: 'q-email' },
            as: 'count',
            peak: true,
          },
          pushServed: { probe: { of: 'served', node: 'prov-push' }, as: 'rate' },
        },
        say: 'Email backed up to {emailWaiting} at its peak while push kept delivering {pushServed} a second as normal.',
      },
    },
    {
      id: 'retries',
      name: 'Retries',
      banner:
        'Backoff means waiting longer after each failed try. The dead letter shelf keeps messages that failed every try.',
      setup: flakyEmail,
      predict: {
        ask: 'Email fails 18% of calls, with two retries. How many are lost?',
        choices: ['About 18%', 'Well under 1%', 'None at all'],
        answer: 1,
      },
      act: {
        label: 'Retry email with backoff',
        change: { kind: 'build', build: withRetryQueue },
      },
      watch: [
        {
          when: [
            { probe: { of: 'delivered', node: 'retryq' }, atLeast: 20 },
            { probe: { of: 'deadLetters', node: 'retryq' }, atLeast: 1 },
          ],
          holdMs: 500,
        },
      ],
      figs: [
        { probe: { of: 'delivered', node: 'retryq' }, label: 'delivered a second' },
        {
          probe: { of: 'redelivering', node: 'retryq' },
          label: 'tried again a second',
        },
        {
          probe: { of: 'deadLetters', node: 'retryq' },
          label: 'on the dead letter shelf',
        },
      ],
      facts: {
        redeliveryRate: {
          probe: { of: 'redelivering', node: 'retryq' },
          as: 'rate',
          peak: true,
        },
        delivered: { probe: { of: 'delivered', node: 'retryq' }, as: 'rate' },
        deadLetters: { probe: { of: 'deadLetters', node: 'retryq' }, as: 'count' },
        deadShare: { probe: { of: 'deadShare', node: 'retryq' }, as: 'pct' },
      },
      why: '{delivered} a second got through, even as up to {redeliveryRate} failed tries a second were sent again. {deadLetters} messages ran out of tries ({deadShare}) and wait on the shelf.',
      interviewers: {
        ask: 'How do you retry safely?',
        hint: 'Cap the attempts, wait longer each time, add randomness (jitter), retry at one layer, and only repeat safe operations. Stacked retries multiply the load.',
      },
      whatIf: {
        label: 'Take the provider down',
        node: 'provider',
        fault: 'restart',
        opts: { downMs: 4000 },
        watch: [
          { when: [{ probe: { of: 'deadLetters', node: 'retryq' }, atLeast: 60 }] },
          {
            when: [
              { probe: { of: 'fault', node: 'provider', kind: 'restart' }, below: 1 },
            ],
          },
        ],
        figs: [
          {
            probe: { of: 'deadLetters', node: 'retryq' },
            label: 'on the dead letter shelf',
          },
          {
            probe: { of: 'redelivering', node: 'retryq' },
            label: 'tried again a second',
          },
          {
            probe: { of: 'fault', node: 'provider', kind: 'restart' },
            label: 'provider',
          },
        ],
        facts: {
          deadLetters: { probe: { of: 'deadLetters', node: 'retryq' }, as: 'count' },
          redeliveryRate: {
            probe: { of: 'redelivering', node: 'retryq' },
            as: 'rate',
            peak: true,
          },
        },
        say: 'With the provider down, {deadLetters} messages ran out of tries. Retries cannot beat an outage, adding up to {redeliveryRate} a second of calls to it.',
      },
    },
    {
      id: 'idempotent',
      name: 'No double sends',
      banner:
        'Retries can send a message twice. An idempotency key is an ID that lets the receiver spot a repeat.',
      setup: slowAnswers,
      predict: {
        ask: 'The answer comes back late. What does our retry do?',
        choices: [
          'Nothing, it knows it went',
          'It sends the message again',
          'It drops the message',
        ],
        answer: 1,
      },
      act: {
        label: 'Give each message an ID',
        change: { kind: 'build', build: withKeys },
      },
      watch: [
        {
          when: [
            { probe: { of: 'delivered', node: 'retryq' }, atLeast: 20 },
            { probe: { of: 'served', node: 'phone' }, atLeast: 20 },
          ],
          holdMs: 6000,
        },
      ],
      figs: [
        {
          probe: { of: 'redelivering', node: 'retryq' },
          label: 'tried again a second',
        },
        { probe: { of: 'served', node: 'phone' }, label: 'sends reaching the phone' },
        {
          probe: { of: 'repeats', node: 'phone', against: 'retryq' },
          label: 'messages sent twice',
        },
      ],
      facts: {
        redeliveryRate: {
          probe: { of: 'redelivering', node: 'retryq' },
          as: 'rate',
          peak: true,
        },
        sentTwice: {
          probe: { of: 'repeats', node: 'phone', against: 'retryq' },
          as: 'count',
        },
      },
      why: 'Messages sent twice stayed at {sentTwice}, even with retries up to {redeliveryRate} a second. With IDs, the provider answers repeats from its first answer.',
      interviewers: {
        ask: 'Where do you check for duplicates?',
        hint: 'Use a stable notification ID as the key. A repeat key returns the first result instead of redoing the work. Payment APIs use the same idea.',
      },
      whatIf: {
        label: 'Make the provider forget IDs',
        node: 'provider',
        patch: { idempotencyKeys: 0 },
        watch: [
          {
            when: [
              {
                probe: { of: 'repeats', node: 'phone', against: 'retryq' },
                atLeast: 40,
              },
            ],
          },
        ],
        figs: [
          {
            probe: { of: 'repeats', node: 'phone', against: 'retryq' },
            label: 'messages sent twice',
          },
          {
            probe: { of: 'redelivering', node: 'retryq' },
            label: 'tried again a second',
          },
        ],
        facts: {
          sentTwice: {
            probe: { of: 'repeats', node: 'phone', against: 'retryq' },
            as: 'count',
          },
        },
        say: 'Without IDs, messages sent twice climbed to {sentTwice}, and the sender could not tell. The answer looked like a failure, though the work was done.',
      },
    },
    {
      id: 'campaign',
      name: 'A campaign blast',
      banner:
        'A campaign sends one message to a huge group. A load shedder drops low-priority traffic first, so login codes still arrive.',
      setup: withCampaign,
      predict: {
        ask: 'A campaign floods us. What protects urgent messages better?',
        choices: [
          'A rate limiter alone',
          'A shedder dropping low priority first',
          'Nothing is needed',
        ],
        answer: 1,
      },
      act: {
        label: 'Add a load shedder up front',
        change: { kind: 'build', build: withShedder },
      },
      watch: [
        { when: [{ probe: { of: 'arriving', node: 'client' }, atLeast: 1000 }] },
        { when: [{ probe: { of: 'arriving', node: 'client' }, below: 300 }] },
      ],
      figs: [
        { probe: { of: 'arriving', node: 'shedder' }, label: 'messages arriving' },
        { probe: { of: 'highKept', node: 'shedder' }, label: 'urgent let through' },
        {
          probe: { of: 'lowRefused', node: 'shedder' },
          label: 'low priority turned away',
        },
        { probe: { of: 'waiting', node: 'q-push' }, label: 'push waiting' },
      ],
      facts: {
        offeredRps: {
          probe: { of: 'arriving', node: 'shedder' },
          as: 'rate',
          peak: true,
        },
        highKept: {
          probe: { of: 'highKept', node: 'shedder' },
          as: 'rate',
          peak: true,
        },
        highRefused: {
          probe: { of: 'highRefused', node: 'shedder' },
          as: 'rate',
          peak: true,
        },
        lowRefused: {
          probe: { of: 'lowRefused', node: 'shedder' },
          as: 'rate',
          peak: true,
        },
        queuePeak: {
          probe: { of: 'waiting', node: 'q-push' },
          as: 'count',
          peak: true,
        },
      },
      why: 'At the peak, {highKept} a second of urgent traffic got through, {highRefused} turned away, while {lowRefused} of low priority was shed. Failing counts what was turned away on purpose.',
      interviewers: {
        ask: 'How do you stop too many notifications to one person?',
        hint: 'One central gateway decides whether, when and where each notification goes, and batches or drops duplicates. Our limiter is global, not per user.',
      },
      whatIf: {
        label: 'Make the campaign five times bigger',
        node: 'client',
        patch: { rps: CAMPAIGN_RPS * 5 },
        watch: [
          { when: [{ probe: { of: 'arriving', node: 'client' }, atLeast: 5000 }] },
        ],
        figs: [
          { probe: { of: 'arriving', node: 'shedder' }, label: 'messages arriving' },
          { probe: { of: 'highKept', node: 'shedder' }, label: 'urgent let through' },
          {
            probe: { of: 'lowRefused', node: 'shedder' },
            label: 'low priority turned away',
          },
        ],
        facts: {
          lowRefused: {
            probe: { of: 'lowRefused', node: 'shedder' },
            as: 'rate',
            peak: true,
          },
          highKept: {
            probe: { of: 'highKept', node: 'shedder' },
            as: 'rate',
            peak: true,
          },
          highRefused: {
            probe: { of: 'highRefused', node: 'shedder' },
            as: 'rate',
            peak: true,
          },
        },
        say: 'At the peak the shedder turned away {lowRefused} a second of low priority. Urgent traffic got {highKept} a second, but {highRefused} a second was lost. Sizing still matters.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'You added a shedder, a line per channel, email retries and ID checks. Let it settle for a few seconds.',
      setup: (t) => ({
        ...t,
        nodes: t.nodes.map((n) =>
          n.id === 'client'
            ? {
                ...n,
                config: { ...n.config, traffic: 'steady' as const, rps: SENDERS_RPS },
              }
            : n,
        ),
      }),
      watch: [
        {
          when: [
            { probe: { of: 'goodput' }, atLeast: 150 },
            { probe: { of: 'delivered', node: 'retryq' }, atLeast: 20 },
            { probe: { of: 'waiting', node: 'q-push' }, below: 10 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'goodput' }, label: 'answered a second' },
        {
          probe: { of: 'served', node: 'prov-push' },
          label: 'push delivered a second',
        },
        {
          probe: { of: 'delivered', node: 'retryq' },
          label: 'email delivered a second',
        },
        {
          probe: { of: 'deadLetters', node: 'retryq' },
          label: 'on the dead letter shelf',
        },
      ],
      facts: {
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        pushServed: { probe: { of: 'served', node: 'prov-push' }, as: 'rate' },
        emailDelivered: { probe: { of: 'delivered', node: 'retryq' }, as: 'rate' },
        deadLetters: { probe: { of: 'deadLetters', node: 'retryq' }, as: 'count' },
      },
      why: 'Final numbers: senders get {goodputRps} answers a second, push delivers {pushServed} and email {emailDelivered} a second. The dead letter shelf holds {deadLetters}, counted not lost.',
      wrapUp: {
        cannotShow: [
          {
            say: 'Per-user limits and frequency caps. The rate limiter here is one token bucket for the whole node, not one per user, so how many messages one person gets in a day is not modelled.',
            ref: LINKEDIN_ATC,
          },
          {
            say: 'Jitter and a retry budget. The engine retries with backoff and adds some randomness of its own, but you cannot set it or switch it off to compare. Why jitter matters is arithmetic and reading, not something you can turn on.',
            ref: AWS_RETRIES,
          },
          {
            say: 'Telling temporary errors from permanent ones. Real systems skip retries on errors that will never succeed, such as a bad address. Every error in the engine is alike.',
            ref: AWS_RETRIES,
          },
          {
            say: 'Templates and user settings. Filling a template, opt-outs and quiet hours are checks a worker makes before the send. Breakscale has no message content or preferences, and Hello Interview puts templates out of scope.',
            ref: HELLO_NOTIFY,
          },
          {
            say: "Real push, text and email providers. The simulator's provider is a plain service. Token expiry, provider limits and bounced addresses are not modelled.",
            ref: COURSE_NOTES,
          },
          {
            say: "Scheduling by time of day, batching and digests. LinkedIn's gateway holds and combines notifications. The engine has a cron kind, but not per-user timing.",
            ref: LINKEDIN_ATC,
          },
          {
            say: 'Choosing the channel and failing over to another provider. The engine does not pick a channel per user, and it does not switch providers on failure.',
            ref: LINKEDIN_ATC,
          },
          {
            say: 'A lost answer on the wire. The simulator can cut the answers on one link, but the lesson card cannot, so step five uses an answer that comes back too late. To the sender the two look the same: it stops waiting and tries again.',
            ref: AWS_RETRIES,
          },
        ],
        reading: [
          {
            ref: HELLO_NOTIFY,
            note: 'Requirements and the 5,000 a second target. Partly paywalled, so the deep dives are not free.',
          },
          {
            ref: COURSE_NOTES,
            note: 'Commercial KodeKloud course notes, so a secondary source. Read it for head-of-line blocking, backoff, the dead letter queue and checking for duplicates by notification ID.',
          },
          {
            ref: AWS_RETRIES,
            note: 'A primary source on why retries can multiply load and how jitter helps.',
          },
          {
            ref: STRIPE_IDEM,
            note: 'A primary source on idempotency keys for safe retries. It is about payments, so the idea transfers, not the code.',
          },
          {
            ref: LINKEDIN_ATC,
            note: 'A primary source: one gateway deciding what each member gets. A 2018 post describing LinkedIn then, not a recipe.',
          },
        ],
      },
    },
  ],
};
