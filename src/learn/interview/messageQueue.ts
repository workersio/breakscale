import type { Question, Ref } from './types';
import {
  HOT_SKEW,
  LANES,
  LONGER_RETENTION,
  MANY_READERS,
  MORE_LANES,
  MORE_READERS,
  OUTAGE_MS,
  SLOW_ALERTS,
  SLOW_BILLING_MS,
  startDesign,
  withLog,
  withMoreLanes,
  withOrders,
  withQueue,
  withRepeats,
  withShortRetention,
} from './messageQueue.designs';

/* ------------------------------------------------------------------ *
 * "Design a distributed message queue", the question and six steps.
 *
 * Every claim below is checked against the engine in messageQueue.test.ts,
 * at several seeds. Copy never states a result: each `{name}` hole is a
 * reading taken when the step ticks. The ideas are put in our own words and
 * linked to the free pages that teach them. Nothing here says a real company
 * built it this way.
 * ------------------------------------------------------------------ */

const KAFKA_DESIGN: Ref = {
  text: 'Kafka docs: Design',
  href: 'https://kafka.apache.org/43/design/design/',
};
const KAFKA_INTRO: Ref = {
  text: 'Kafka docs: Introduction',
  href: 'https://kafka.apache.org/43/getting-started/introduction/',
};
const CONFLUENT_COURSE: Ref = {
  text: 'Confluent Developer: Consumer group protocol',
  href: 'https://developer.confluent.io/courses/architecture/consumer-group-protocol',
};
const CONFLUENT_BLOG: Ref = {
  text: 'Confluent blog: Consumer group strategy',
  href: 'https://www.confluent.io/blog/kafka-consumer-group-partition-strategy/',
};
const PRIMER: Ref = {
  text: 'System Design Primer',
  href: 'https://github.com/donnemartin/system-design-primer',
};

export const MESSAGE_QUEUE: Question = {
  id: 'message-queue',
  name: 'Design a distributed message queue',
  blurb:
    'A log lets fast senders and slow readers share one stream. Watch what readers, lanes and memory limits really change.',
  intro: {
    title: 'The question',
    does: [
      'Producers add messages to a named topic.',
      'Consumers read in order, and many can read the same topic.',
      'Old messages stay readable until they expire.',
    ],
    how: {
      by: KAFKA_DESIGN,
      lines: [
        'Order is kept inside one partition (one lane of the topic), not across the whole topic.',
        'A message counts as committed once every in-sync copy has it, so it survives while one copy lives.',
        'Delivery is at least once by default, so a message can arrive twice.',
        'Retention is a setting per topic: how long, or how much, the log keeps.',
      ],
    },
    quoted: [
      {
        by: 'The Kafka introduction shows',
        say: 'a common production setup keeps 3 copies of each partition.',
        ref: KAFKA_INTRO,
      },
      {
        by: 'This lesson assumes',
        say: 'made-up round numbers: 10,000 messages a second, 1 KB each, kept 7 days, 3 copies. That is about 18 TB.',
        ref: KAFKA_DESIGN,
      },
    ],
    headline: 'Often three copies of every message',
    method:
      'Messages a second, times bytes each, times seconds kept, times copies, is the disk you need.',
    framing: {
      say: 'This path teaches how a log lets fast senders and slow readers share one stream.',
      ref: KAFKA_INTRO,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'queue',
      name: 'A queue',
      banner:
        'A queue is a waiting line for jobs. Senders drop jobs in and move on. A worker takes them out.',
      predict: {
        ask: 'A burst arrives. What does the line do?',
        choices: [
          'It grows, then drains',
          'It drops everything',
          'It slows the senders',
        ],
        answer: 0,
      },
      act: {
        label: 'Add a queue and a worker',
        change: { kind: 'build', build: withQueue },
      },
      watch: [
        { when: [{ probe: { of: 'waiting', node: 'queue' }, atLeast: 60 }] },
        { when: [{ probe: { of: 'waiting', node: 'queue' }, below: 5 }], holdMs: 500 },
      ],
      figs: [
        { probe: { of: 'waiting', node: 'queue' }, label: 'jobs waiting in the line' },
        { probe: { of: 'refused', node: 'queue' }, label: 'jobs turned away a second' },
        { probe: { of: 'goodput' }, label: 'senders answered a second' },
      ],
      facts: {
        depth: { probe: { of: 'waiting', node: 'queue' }, as: 'count', peak: true },
        limit: {
          probe: { of: 'setting', node: 'queue', field: 'queueLimit' },
          as: 'count',
        },
        now: { probe: { of: 'waiting', node: 'queue' }, as: 'count' },
        refused: { probe: { of: 'refused', node: 'queue' }, as: 'rate', peak: true },
      },
      why: 'The line peaked at {depth} of {limit} jobs, then drained to {now}. Senders were answered at once, and {refused} a second were turned away at worst.',
      interviewers: {
        ask: 'What happens when the queue is full?',
        hint: 'Pick one on purpose. Refuse new work so senders back off and retry later, or drop the oldest work.',
      },
      whatIf: {
        label: 'Worker stops for a while',
        node: 'worker',
        ring: 'queue',
        fault: 'pause',
        opts: { pauseMs: OUTAGE_MS },
        watch: [
          {
            when: [
              { probe: { of: 'fault', node: 'worker', kind: 'pause' }, atLeast: 1 },
            ],
          },
          {
            when: [
              { probe: { of: 'fault', node: 'worker', kind: 'pause' }, below: 1 },
              { probe: { of: 'waiting', node: 'queue' }, below: 40 },
            ],
          },
        ],
        figs: [
          {
            probe: { of: 'waiting', node: 'queue' },
            label: 'jobs waiting in the line',
          },
          {
            probe: { of: 'refused', node: 'queue' },
            label: 'jobs turned away a second',
          },
        ],
        facts: {
          depth: { probe: { of: 'waiting', node: 'queue' }, as: 'count', peak: true },
          refused: { probe: { of: 'refused', node: 'queue' }, as: 'rate', peak: true },
        },
        say: 'With the worker paused, the line reached {depth} at worst, and {refused} jobs a second were turned away at most.',
      },
    },
    {
      id: 'log',
      name: 'A log',
      banner:
        'A stream keeps every message for a while. It is split into lanes called partitions. Each lane stays in order.',
      predict: {
        ask: 'Two readers want the same messages. Can both have them?',
        choices: [
          'Yes, each reads on its own',
          'No, the first reader takes them',
          'Only after making a copy',
        ],
        answer: 0,
      },
      act: {
        label: 'Swap the queue for a log',
        change: { kind: 'build', build: withLog },
      },
      watch: [
        {
          when: [
            { probe: { of: 'behindGroup', node: 'broker', group: 0 }, atLeast: 150 },
            { probe: { of: 'behindGroup', node: 'broker', group: 1 }, below: 25 },
          ],
          holdMs: 1000,
        },
      ],
      figs: [
        {
          probe: { of: 'behindGroup', node: 'broker', group: 0 },
          label: 'messages billing is behind',
        },
        {
          probe: { of: 'behindGroup', node: 'broker', group: 1 },
          label: 'messages alerts is behind',
        },
        { probe: { of: 'failing' }, label: 'sends failing' },
      ],
      facts: {
        lagSlow: {
          probe: { of: 'behindGroup', node: 'broker', group: 0 },
          as: 'count',
        },
        lagFast: {
          probe: { of: 'behindGroup', node: 'broker', group: 1 },
          as: 'count',
        },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'The billing reader trailed by {lagSlow} messages. The alerts reader trailed by {lagFast}. Senders saw {failing} errors.',
      interviewers: {
        ask: 'Where must message order hold?',
        hint: 'Messages with the same key go to the same partition, so order holds per key, not across the whole topic.',
      },
      whatIf: {
        label: 'Slow the alerts reader',
        node: 'alerts',
        ring: 'broker',
        fault: 'slow',
        opts: { factor: SLOW_ALERTS },
        watch: [
          {
            when: [
              { probe: { of: 'fault', node: 'alerts', kind: 'slow' }, atLeast: 1 },
              { probe: { of: 'behindGroup', node: 'broker', group: 1 }, atLeast: 100 },
            ],
            holdMs: 1000,
          },
        ],
        figs: [
          {
            probe: { of: 'behindGroup', node: 'broker', group: 1 },
            label: 'messages alerts is behind',
          },
          {
            probe: { of: 'served', node: 'billing' },
            label: 'billing finished a second',
          },
        ],
        facts: {
          lagFast: {
            probe: { of: 'behindGroup', node: 'broker', group: 1 },
            as: 'count',
          },
          rate: { probe: { of: 'served', node: 'billing' }, as: 'rate' },
          failing: { probe: { of: 'failing' }, as: 'pct' },
        },
        say: 'With alerts slowed, it fell {lagFast} behind. Billing still finished {rate} a second, and senders saw {failing} errors.',
      },
    },
    {
      id: 'readers',
      name: 'More readers',
      banner:
        'Readers are falling behind. The obvious fix is more readers. Try it, then watch the lag.',
      ring: 'billing',
      predict: {
        ask: 'Lag is growing. You quadruple the readers. What happens?',
        choices: [
          'Lag drains much faster',
          'Lag keeps growing, same speed',
          'Lag drains a little',
        ],
        answer: 1,
      },
      act: {
        label: 'Quadruple the readers',
        change: { kind: 'config', node: 'billing', patch: { instances: MANY_READERS } },
      },
      watch: [
        {
          when: [
            {
              probe: { of: 'setting', node: 'billing', field: 'instances' },
              atLeast: MANY_READERS,
            },
            { probe: { of: 'behindGroup', node: 'broker', group: 0 }, atLeast: 400 },
          ],
          holdMs: 1000,
        },
      ],
      figs: [
        {
          probe: { of: 'served', node: 'billing' },
          label: 'billing finished a second',
        },
        {
          probe: { of: 'behindGroup', node: 'broker', group: 0 },
          label: 'messages billing is behind',
        },
        { probe: { of: 'running', node: 'billing' }, label: 'readers running' },
      ],
      facts: {
        instances: {
          probe: { of: 'setting', node: 'billing', field: 'instances' },
          as: 'count',
        },
        partitions: {
          probe: { of: 'setting', node: 'broker', field: 'partitions' },
          as: 'count',
        },
        rate: { probe: { of: 'served', node: 'billing' }, as: 'rate', peak: true },
        rateBefore: {
          probe: { of: 'served', node: 'billing' },
          as: 'rate',
          before: true,
        },
        lag: { probe: { of: 'behindGroup', node: 'broker', group: 0 }, as: 'count' },
      },
      why: '{instances} readers on {partitions} lanes finished {rate} a second at most, against {rateBefore} before. Lag kept growing and is now {lag}.',
      interviewers: {
        ask: 'How many consumers should I run?',
        hint: 'No more than partitions. A partition is the unit of parallel work in a group, and spare readers sit idle.',
      },
      whatIf: {
        label: 'Double the readers again',
        node: 'billing',
        ring: 'broker',
        patch: { instances: MORE_READERS },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'billing', field: 'instances' },
                atLeast: MORE_READERS,
              },
            ],
            holdMs: 2000,
          },
        ],
        figs: [
          {
            probe: { of: 'served', node: 'billing' },
            label: 'billing finished a second',
          },
          {
            probe: { of: 'behindGroup', node: 'broker', group: 0 },
            label: 'messages billing is behind',
          },
        ],
        facts: {
          instances2: {
            probe: { of: 'setting', node: 'billing', field: 'instances' },
            as: 'count',
          },
          rate2: { probe: { of: 'served', node: 'billing' }, as: 'rate' },
          lag2: {
            probe: { of: 'behindGroup', node: 'broker', group: 0 },
            as: 'count',
          },
        },
        say: 'At {instances2} readers the group still finished {rate2} a second, and lag was {lag2}.',
      },
    },
    {
      id: 'lanes',
      name: 'More lanes',
      banner:
        'Lanes set how many messages a group can read at once. Add lanes, then add readers to use them.',
      ring: 'broker',
      predict: {
        ask: `From ${LANES} lanes to ${MORE_LANES}, with ${MANY_READERS} readers. Does billing keep up?`,
        choices: [
          'Yes, the lag stays small',
          'No, lag keeps growing',
          'Only for a little while',
        ],
        answer: 0,
      },
      act: {
        label: `Use ${MORE_LANES} lanes`,
        change: { kind: 'build', build: withMoreLanes },
      },
      watch: [
        {
          when: [
            {
              probe: { of: 'setting', node: 'broker', field: 'partitions' },
              atLeast: MORE_LANES,
            },
            { probe: { of: 'behindGroup', node: 'broker', group: 0 }, below: 100 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        {
          probe: { of: 'served', node: 'billing' },
          label: 'billing finished a second',
        },
        {
          probe: { of: 'behindGroup', node: 'broker', group: 0 },
          label: 'messages billing is behind',
        },
      ],
      facts: {
        partitions: {
          probe: { of: 'setting', node: 'broker', field: 'partitions' },
          as: 'count',
        },
        instances: {
          probe: { of: 'setting', node: 'billing', field: 'instances' },
          as: 'count',
        },
        rate: { probe: { of: 'served', node: 'billing' }, as: 'rate', peak: true },
        rateBefore: {
          probe: { of: 'served', node: 'billing' },
          as: 'rate',
          before: true,
        },
        lag: { probe: { of: 'behindGroup', node: 'broker', group: 0 }, as: 'count' },
      },
      why: 'With {partitions} lanes and {instances} readers the group kept up. It finished {rate} a second at most, against {rateBefore} before, and lag stayed near {lag}.',
      interviewers: {
        ask: 'How many partitions should a topic have?',
        hint: "Our rule of thumb: enough for the speed you need divided by one reader's speed, with spare room. Adding lanes later changes where keys land.",
      },
      whatIf: {
        label: 'Make one key very hot',
        node: 'client',
        ring: 'broker',
        patch: { keySkew: HOT_SKEW },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'client', field: 'keySkew' },
                atLeast: HOT_SKEW,
              },
              { probe: { of: 'behindGroup', node: 'broker', group: 0 }, atLeast: 150 },
            ],
            holdMs: 1000,
          },
        ],
        figs: [
          {
            probe: { of: 'served', node: 'billing' },
            label: 'billing finished a second',
          },
          {
            probe: { of: 'behindGroup', node: 'broker', group: 0 },
            label: 'messages billing is behind',
          },
        ],
        facts: {
          rate: { probe: { of: 'served', node: 'billing' }, as: 'rate' },
          lag: { probe: { of: 'behindGroup', node: 'broker', group: 0 }, as: 'count' },
        },
        say: 'A hot key stays in one lane, so the others could not help. The group finished {rate} a second and lag climbed to {lag}.',
      },
    },
    {
      id: 'retention',
      name: 'Retention',
      banner:
        'The log forgets old messages. A reader too far behind skips ahead and never sees them.',
      setup: withShortRetention,
      ring: 'broker',
      predict: {
        ask: 'Retention is small and the reader is slow. What is lost?',
        choices: [
          'Nothing, the log waits',
          'The oldest unread messages',
          'The newest ones',
        ],
        answer: 1,
      },
      act: {
        label: 'Slow the reader down',
        change: {
          kind: 'config',
          node: 'billing',
          patch: { serviceMs: SLOW_BILLING_MS },
        },
      },
      watch: [
        {
          when: [
            {
              probe: { of: 'setting', node: 'billing', field: 'serviceMs' },
              atLeast: SLOW_BILLING_MS,
            },
            { probe: { of: 'expired', node: 'broker' }, atLeast: 10 },
          ],
          holdMs: 1000,
        },
      ],
      figs: [
        {
          probe: { of: 'behindGroup', node: 'broker', group: 0 },
          label: 'messages billing is behind',
        },
        {
          probe: { of: 'expired', node: 'broker' },
          label: 'messages aging out a second',
        },
      ],
      facts: {
        lag: { probe: { of: 'behindGroup', node: 'broker', group: 0 }, as: 'count' },
        limit: {
          probe: { of: 'setting', node: 'broker', field: 'queueLimit' },
          as: 'count',
        },
        expired: { probe: { of: 'expired', node: 'broker' }, as: 'rate', peak: true },
      },
      why: 'The log keeps only {limit} messages. Lag reached {lag}, and at worst {expired} a second aged out before the reader saw them.',
      interviewers: {
        ask: 'How do you know a reader is losing data?',
        hint: 'Watch its lag against retention and alert well before the two meet.',
      },
      whatIf: {
        label: 'Double the retention',
        node: 'broker',
        patch: { queueLimit: LONGER_RETENTION },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'broker', field: 'queueLimit' },
                atLeast: LONGER_RETENTION,
              },
              { probe: { of: 'expired', node: 'broker' }, below: 1 },
            ],
          },
          {
            when: [{ probe: { of: 'expired', node: 'broker' }, atLeast: 10 }],
            holdMs: 500,
          },
        ],
        figs: [
          {
            probe: { of: 'behindGroup', node: 'broker', group: 0 },
            label: 'messages billing is behind',
          },
          {
            probe: { of: 'expired', node: 'broker' },
            label: 'messages aging out a second',
          },
        ],
        facts: {
          lag: { probe: { of: 'behindGroup', node: 'broker', group: 0 }, as: 'count' },
          limit: {
            probe: { of: 'setting', node: 'broker', field: 'queueLimit' },
            as: 'count',
          },
          expired: { probe: { of: 'expired', node: 'broker' }, as: 'rate' },
        },
        say: 'More room only delayed it. Lag is {lag}, the log keeps {limit}, and {expired} a second age out again. Faster readers are the fix.',
      },
    },
    {
      id: 'twice',
      name: 'Twice',
      banner:
        'Messages can arrive twice, when a network resends one or a reader crashes before saying done. Watch what a repeat does.',
      setup: withOrders,
      ring: 'db',
      predict: {
        ask: 'A message arrives twice at a payment store. What happens?',
        choices: [
          'Nothing, it is ignored',
          'The customer is charged twice',
          'The queue notices and stops it',
        ],
        answer: 1,
      },
      act: {
        label: 'Let messages repeat',
        change: { kind: 'build', build: withRepeats },
      },
      watch: [
        { when: [{ probe: { of: 'doubleCharges' }, atLeast: 20 }], holdMs: 1000 },
      ],
      figs: [
        { probe: { of: 'doubleCharges' }, label: 'recent payments charged twice' },
        { probe: { of: 'failing' }, label: 'sends failing' },
        { probe: { of: 'refused', node: 'queue' }, label: 'jobs turned away a second' },
      ],
      facts: {
        doubleCharges: { probe: { of: 'doubleCharges' }, as: 'count' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'Nothing was lost and {failing} of sends failed, yet {doubleCharges} recent payments were charged twice.',
      interviewers: {
        ask: 'Can you promise exactly once?',
        hint: 'Across systems you usually get at least once plus safe repeats. Kafka does exactly once only inside its own transactions.',
      },
      whatIf: {
        label: 'Turn idempotency keys on',
        node: 'db',
        patch: { idempotencyKeys: 1 },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'db', field: 'idempotencyKeys' },
                atLeast: 1,
              },
              { probe: { of: 'doubleCharges' }, below: 1 },
            ],
            holdMs: 1000,
          },
        ],
        figs: [
          { probe: { of: 'doubleCharges' }, label: 'recent payments charged twice' },
        ],
        facts: { doubleCharges: { probe: { of: 'doubleCharges' }, as: 'count' } },
        say: 'Repeats kept arriving, yet recent double charges fell to {doubleCharges}. A repeat with a saved key gets the old answer.',
      },
      wrapUp: {
        cannotShow: [
          {
            say: 'Copies of each lane on other machines, with a leader and followers, are not modelled. Kafka calls a message committed once every in-sync copy has it.',
            ref: KAFKA_DESIGN,
          },
          {
            say: 'When a reader joins or leaves, the group reshuffles its lanes and pauses. That pause, called a rebalance, is not shown here.',
            ref: CONFLUENT_COURSE,
          },
          {
            say: 'A reader here has a lag, not a cursor you can rewind, so replaying old messages is not shown.',
            ref: KAFKA_INTRO,
          },
          {
            say: 'Log compaction, transactions and the exactly once mode inside Kafka are not modelled. Step six shows safe repeats with keys instead.',
            ref: KAFKA_DESIGN,
          },
          {
            say: 'Why real logs are fast (disk, batching, cache), real key hashing, and where brokers sit are not shown. Here a key picks its lane by its remainder over the lane count.',
            ref: KAFKA_DESIGN,
          },
          {
            say: 'Step six uses a plain queue and a resending cable, since the double charge check follows work a sender started. A reader crashing before it says done is not modelled.',
            ref: PRIMER,
          },
        ],
        reading: [
          {
            ref: KAFKA_DESIGN,
            note: 'The official design page: delivery promises, copies, retention and compaction.',
          },
          {
            ref: KAFKA_INTRO,
            note: 'Topics, partitions, per-lane order and why events are not deleted when read.',
          },
          {
            ref: CONFLUENT_COURSE,
            note: 'A vendor course on groups: the partition is the unit of parallel reading.',
          },
          {
            ref: CONFLUENT_BLOG,
            note: 'A vendor blog with a four readers on eight partitions example, and a lag column. It favours Kafka.',
          },
          {
            ref: PRIMER,
            note: 'Queue basics and back pressure only. It does not cover at least once.',
          },
        ],
      },
    },
  ],
};
