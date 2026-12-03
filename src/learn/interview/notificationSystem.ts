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
      'Let other services ask for a notification to a user, by push, email or SMS, now or at a set time.',
      'Send a campaign: one message to a whole group of users.',
      'Let users set preferences, such as opting out of a channel and quiet hours.',
      'Hello Interview leaves template management, delivery analytics, in-app feeds and frequency capping out of scope, so this path does too.',
    ],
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
        say: '10 million notifications a day. Spread evenly that is about 100 a second (10,000,000 / 86,400 is about 116, and the page rounds it to 100).',
        ref: { text: 'Hello Interview', href: HELLO_NOTIFY.href },
      },
      {
        by: 'Hello Interview assumes',
        say: 'a 9am campaign sends 1 million notifications within 5 minutes, which is over 3,000 a second (1,000,000 / 300).',
        ref: { text: 'Hello Interview', href: HELLO_NOTIFY.href },
      },
      {
        by: 'Hello Interview assumes',
        say: 'the design is sized for 5,000 a second, about 50 times the steady rate, because the spike drives the design, not the average.',
        ref: { text: 'Hello Interview', href: HELLO_NOTIFY.href },
      },
    ],
    method:
      'To get a steady rate, divide what happens in a day by 86,400, the seconds in a day. Then ask what the worst burst looks like, and design for that. The simulator runs at a much smaller scale than these figures, so read its numbers as shapes, not as sizing.',
    framing: {
      say: 'This path teaches how systems behave when they get busy. Interview practice is a bonus: Hello Interview says entry-level roles usually do not include a system design interview.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'call-direct',
      name: 'Call the provider',
      banner:
        "A provider is another company's service that actually delivers the message, like a push, SMS or email service. Here our service calls it and waits for the answer before replying. Add it, then try making it slow.",
      predict: {
        ask: 'The provider gets slow. What happens to the apps asking us to send?',
        choices: [
          'Nothing, they only talk to us',
          'They wait or fail too',
          "Only the slow provider's messages are affected",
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
        { probe: { of: 'busy', node: 'notify' }, label: 'notify service full' },
        { probe: { of: 'busy', node: 'provider' }, label: 'provider full' },
        { probe: { of: 'failing' }, label: 'requests failing' },
        { probe: { of: 'goodput' }, label: 'answered a second' },
      ],
      facts: {
        svcBusy: { probe: { of: 'busy', node: 'notify' }, as: 'pct' },
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        offeredRps: { probe: { of: 'load' }, as: 'rate' },
      },
      why: 'Our service does only a few milliseconds of work itself, yet it is {svcBusy} full, because every call holds a slot while it waits for the provider. For now {goodputRps} of the {offeredRps} requests a second are answered. The provider sets the pace, and that is the danger.',
      interviewers: {
        ask: 'Why not just call the provider in the request?',
        hint: 'A provider is slow and sometimes down, so a direct call lets its problems reach every sender. The KodeKloud notes and Hello Interview both put a queue in between.',
      },
      whatIf: {
        label: 'What if the provider slows down?',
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
        say: 'With the provider slow, {failRate} of requests failed, and 99 in 100 finished within {p99}. Every sender felt a problem that was not theirs.',
      },
    },
    {
      id: 'queue',
      name: 'A queue',
      banner:
        'A queue is a waiting line that holds messages. A worker takes one message at a time and does the slow part, the call to the provider. The sender gets its answer as soon as the message is in the line.',
      setup: withSlowProvider,
      predict: {
        ask: 'The provider is still slow, but now a queue sits in front. What happens to the senders?',
        choices: [
          'They are still slow',
          'They stay fast while the line grows',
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
        { probe: { of: 'busy', node: 'provider' }, label: 'provider full' },
      ],
      facts: {
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        queuePeak: { probe: { of: 'waiting', node: 'queue' }, as: 'count', peak: true },
        providerBusy: { probe: { of: 'busy', node: 'provider' }, as: 'pct' },
      },
      why: 'With the queue, senders still got {goodputRps} answers a second while the provider, {providerBusy} full, worked through the line at its own pace. The line peaked at {queuePeak} waiting messages. It cannot grow forever: a full line has to turn work away.',
      interviewers: {
        ask: 'What if the line fills up?',
        hint: 'A full queue must turn work away or shed it, so size it and watch its depth. The KodeKloud notes watch queue length and time in line to decide when to add workers.',
      },
      whatIf: {
        label: 'What if the provider slows down again?',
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
        say: 'The line grew to {queuePeak} and 99 in 100 senders still got their answer within {p99}, because they never waited on the provider.',
      },
    },
    {
      id: 'per-channel',
      name: 'A line per channel',
      banner:
        'Push, text and email each use a different provider. If they all share one line and one pool of workers, a slow email provider ties up the workers and push messages wait behind it. Give each channel its own line.',
      setup: sharedChannels,
      predict: {
        ask: 'Only the email provider is slow. With one shared line, what happens to push messages?',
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
      why: 'With one shared line, up to {sharedWaiting} messages of every channel were waiting, push ones among them. With a line each, the push line never held more than {pushWaiting} waiting while the email line grew to {emailWaiting}. Push delivered {pushServed} a second, and only email waits.',
      interviewers: {
        ask: 'Why a queue per channel, not one for everything?',
        hint: "Head-of-line blocking: one slow message at the front of a shared line holds up everything behind it. Channels also scale and fail on their own. This is the KodeKloud notes' reasoning. We could not check it in a first-party engineering post, so treat it as a common design, not a rule.",
      },
      whatIf: {
        label: 'What if the email provider gets even slower?',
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
        say: 'Email backed up to {emailWaiting} while push delivered {pushServed} a second as normal.',
      },
    },
    {
      id: 'retries',
      name: 'Retries',
      banner:
        'Backoff means waiting longer after each failed try. A dead letter shelf holds messages that failed every try, so they are counted instead of lost. Here the email provider fails some of its calls.',
      setup: flakyEmail,
      predict: {
        ask: 'The provider fails 15% of calls and we retry twice. About how many messages end up lost?',
        choices: ['About 15%', 'Well under 1%', 'None at all'],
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
          holdMs: 2000,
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
      why: 'At its busiest, {redeliveryRate} failed tries a second were sent again, and {delivered} a second got through. So far {deadLetters} messages ran out of tries and sit on the dead letter shelf, counted instead of lost. That is {deadShare} of the messages the retry line has finished with.',
      interviewers: {
        ask: 'How do you retry safely?',
        hint: "Cap the attempts, wait longer each time, add randomness (jitter) so clients do not retry in step, retry at one layer only, and only retry operations that are safe to repeat. The AWS Builders' Library gives an example: 3 retries at each of 5 layers means up to 243 times the load on the bottom layer (3 to the 5th).",
      },
      whatIf: {
        label: 'What if the provider goes down for a while?',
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
        say: 'With the provider down, {deadLetters} messages ran out of tries. Retries cannot rescue a long outage. At the worst, retries added {redeliveryRate} a second of extra calls aimed at a provider that was already failing.',
      },
    },
    {
      id: 'idempotent',
      name: 'No double sends',
      banner:
        "At least once means the system keeps trying until it is told done, so a message can arrive more than once. An idempotency key is an ID sent with each request so the receiver can spot a repeat. Here the provider's answers sometimes come back after the sender has stopped waiting.",
      setup: slowAnswers,
      predict: {
        ask: 'The provider sends the message, but its answer comes back too late. What does our retry do?',
        choices: [
          'Nothing, it knows the message went',
          'It sends the message a second time',
          'It drops the message',
        ],
        answer: 1,
      },
      act: {
        label: 'Give each message an ID the provider checks',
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
      why: 'The sender still tried again at up to {redeliveryRate} a second, because late answers look like failures. But with IDs on, the provider answered each repeat from its first answer, and the count of messages sent twice stayed at {sentTwice}.',
      interviewers: {
        ask: 'Where do you check for duplicates?',
        hint: "Use a stable notification ID as the key. Stripe describes a repeat key returning the first result instead of redoing the work. The KodeKloud notes check in a shared store just before the provider call. Stripe's write-up is about payments, so we borrow the idea, not the details.",
      },
      whatIf: {
        label: 'What if the provider forgets the IDs?',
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
        say: 'Without IDs, the count of messages sent twice climbed to {sentTwice}, and the sender could not tell. The work was done, yet the answer looked like a failure.',
      },
    },
    {
      id: 'campaign',
      name: 'A campaign blast',
      banner:
        'A campaign sends one message to a huge group, all at once. A load shedder turns away low-priority traffic first, so urgent messages like a login code still get through. A rate limiter is the same token bucket without priorities.',
      setup: withCampaign,
      predict: {
        ask: 'A campaign floods the system. Which protects the urgent messages better?',
        choices: [
          'A rate limiter alone',
          'A load shedder that drops low-priority traffic first',
          'Nothing is needed',
        ],
        answer: 1,
      },
      act: {
        label: 'Add a load shedder at the front',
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
      why: "At the peak, {offeredRps} messages a second arrived. Urgent traffic kept {highKept} a second, with {highRefused} turned away, while {lowRefused} a second of low priority were turned away. The push line peaked at {queuePeak}. The top bar's Failing counts the messages turned away on purpose.",
      interviewers: {
        ask: 'How do you stop sending too many notifications to one person?',
        hint: "LinkedIn's write-up has one central gateway decide whether, when and on which channel each notification goes. It rate-limits upstream senders and batches, delays and drops duplicate or expired items. Hello Interview marks frequency capping out of scope. The simulator's limiter is global, not per user.",
      },
      whatIf: {
        label: 'What if the campaign is five times bigger?',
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
        say: 'At that size the shedder turned away {lowRefused} a second of low priority, and urgent traffic still got {highKept} a second, with {highRefused} a second of it turned away too. A shedder protects urgent traffic only up to the rate it is set to let through, so the system still has to be sized for the urgent load.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Senders go through a load shedder to the notify service, each channel has its own line and workers, email retries with backoff and keeps its leftovers, and the provider spots repeats. The campaign is over, so give it a few seconds to settle.',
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
      why: 'Final numbers: senders get {goodputRps} answers a second, push delivers {pushServed} a second and email {emailDelivered} a second. The dead letter shelf holds {deadLetters}, counted instead of lost.',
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
