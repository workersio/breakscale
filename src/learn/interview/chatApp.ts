import type { Question, Ref } from './types';
import {
  BUSY_RPS,
  saveFirst,
  startDesign,
  calmDown,
  steadyBusy,
  withBurst,
  withFastStore,
  withGroup,
  withHistory,
  withInbox,
} from './chatApp.designs';

/* ------------------------------------------------------------------ *
 * "Design a chat app", the question and six steps.
 *
 * Every claim below is checked against the engine in chatApp.test.ts, at
 * several seeds. Copy never states a result: each `{name}` hole is a
 * reading taken when the step ticks.
 * ------------------------------------------------------------------ */

const HELLO_WHATSAPP: Ref = {
  text: 'Hello Interview: Design WhatsApp',
  href: 'https://www.hellointerview.com/learn/system-design/problem-breakdowns/whatsapp',
};
const BYTEBYTEGO: Ref = {
  text: 'ByteByteGo: Design a Chat System',
  href: 'https://bytebytego.com/courses/system-design-interview/design-a-chat-system',
};
const DISCORD_STORES: Ref = {
  text: 'Discord: How Discord stores trillions of messages',
  href: 'https://discord.com/blog/how-discord-stores-trillions-of-messages',
};
const SLACK: Ref = {
  text: 'Slack Engineering: Real-time messaging',
  href: 'https://slack.engineering/real-time-messaging/',
};
const DISCORD_ELIXIR: Ref = {
  text: 'Discord: Scaling Elixir to 5,000,000 concurrent users',
  href: 'https://discord.com/blog/how-discord-scaled-elixir-to-5-000-000-concurrent-users',
};
const HELLO_PREPARE: Ref = {
  text: 'Hello Interview: how to prepare',
  href: 'https://www.hellointerview.com/learn/system-design/in-a-hurry/introduction',
};

export const CHAT_APP: Question = {
  id: 'chat-app',
  name: 'Design a chat app',
  blurb: 'Hold connections open, save before you say sent, and fan out to a group.',
  intro: {
    title: 'The question',
    does: [
      'Send a message to one person or a group.',
      'Show it at once to everyone online.',
      'Keep it for anyone offline until they return.',
    ],
    how: {
      by: { text: 'Hello Interview', href: HELLO_WHATSAPP.href },
      lines: [
        'A message reaches an online person in under 500 ms (half a second).',
        'A group has up to 100 people.',
        'A message sent to someone offline is kept for up to 30 days, and delivery is guaranteed: once the sender sees "sent", the message must not be lost.',
        'One account can be signed in on about 3 devices.',
        'Hello Interview presents this as one author’s design and says it is not how real WhatsApp works.',
      ],
    },
    quoted: [
      {
        by: 'Hello Interview assumes',
        say: '200 million users sending about 20 messages a day each, roughly 40,000 messages a second.',
        ref: { text: 'Hello Interview', href: HELLO_WHATSAPP.href },
      },
      {
        by: 'ByteByteGo assumes',
        say: 'About 50 million daily users, groups of up to 100, and roughly 10 GB of memory per million open connections.',
        ref: { text: 'ByteByteGo', href: BYTEBYTEGO.href },
      },
    ],
    headline: 'About 40,000 messages a second',
    method:
      'Divide a day by 86,400 seconds to get a rate. These are teaching figures, not facts about any real product.',
    framing: {
      say: 'This path teaches how systems behave when busy. Interview practice is a bonus.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'connections',
      name: 'Open connections',
      banner:
        'Chat means the server pushes messages to you. Each person holds a connection open at a gateway, the front door.',
      predict: {
        ask: 'People keep connecting. What runs out first?',
        choices: [
          'Chat service power',
          'Gateway connection slots',
          'Message storage space',
        ],
        answer: 1,
      },
      act: {
        label: `Add ${BUSY_RPS} connections a second`,
        change: { kind: 'config', node: 'people', patch: { rps: BUSY_RPS } },
      },
      watch: [
        {
          when: [
            { probe: { of: 'connections', node: 'gw' }, atLeast: 380 },
            { probe: { of: 'turnedAway', node: 'gw' }, atLeast: 5 },
          ],
          holdMs: 1000,
        },
      ],
      figs: [
        { probe: { of: 'connections', node: 'gw' }, label: 'connections open' },
        { probe: { of: 'slots', node: 'gw' }, label: 'connection slots' },
        { probe: { of: 'turnedAway', node: 'gw' }, label: 'connections refused' },
        { probe: { of: 'busy', node: 'chat' }, label: 'chat service busy' },
      ],
      facts: {
        open: { probe: { of: 'connections', node: 'gw' }, as: 'count', peak: true },
        slots: { probe: { of: 'slots', node: 'gw' }, as: 'count' },
        refused: { probe: { of: 'turnedAway', node: 'gw' }, as: 'rate', peak: true },
        chatBusy: { probe: { of: 'busy', node: 'chat' }, as: 'pct', peak: true },
      },
      why: 'At the peak, {open} of {slots} connection slots were held and {refused} a second were refused. The chat service stayed under {chatBusy} busy.',
      interviewers: {
        ask: 'Why not have phones ask for new messages every few seconds?',
        hint: 'Most of those requests come back empty. Long polling helps, and plain polling stays useful as a backstop.',
      },
      whatIf: {
        label: 'Hold connections for less time',
        node: 'gw',
        patch: { connectionMs: 1500 },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'gw', field: 'connectionMs' },
                below: 2500,
              },
              { probe: { of: 'turnedAway', node: 'gw' }, below: 1 },
              { probe: { of: 'connections', node: 'gw' }, below: 350 },
            ],
            holdMs: 1000,
          },
        ],
        figs: [
          { probe: { of: 'connections', node: 'gw' }, label: 'connections open' },
          { probe: { of: 'turnedAway', node: 'gw' }, label: 'connections refused' },
        ],
        facts: {
          hold: {
            probe: { of: 'setting', node: 'gw', field: 'connectionMs' },
            as: 'ms',
          },
          open: { probe: { of: 'connections', node: 'gw' }, as: 'count' },
          slots: { probe: { of: 'slots', node: 'gw' }, as: 'count' },
          refused: { probe: { of: 'turnedAway', node: 'gw' }, as: 'rate' },
        },
        say: 'Held for only {hold}, connections used {open} of {slots} slots and {refused} a second were refused. Slots used equal rate times hold time.',
      },
    },
    {
      id: 'save-first',
      name: 'Save before sent',
      banner:
        'A tick should mean saved. This fast store says "saved" once a message is in memory, and writes to disk later.',
      setup: calmDown,
      predict: {
        ask: 'How many confirmed messages live only in memory?',
        choices: ['None, all are on disk', 'Some, not yet on disk', 'All of them'],
        answer: 1,
      },
      act: {
        label: 'Add a fast store',
        change: { kind: 'build', build: withFastStore },
      },
      watch: [
        {
          when: [{ probe: { of: 'unsaved', node: 'store' }, atLeast: 20 }],
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'unsaved', node: 'store' }, label: 'confirmed, not on disk' },
        { probe: { of: 'served', node: 'store' }, label: 'messages saved a second' },
        { probe: { of: 'failing' }, label: 'messages failing' },
      ],
      facts: {
        unsaved: { probe: { of: 'unsaved', node: 'store' }, as: 'count' },
        rate: { probe: { of: 'served', node: 'store' }, as: 'rate' },
      },
      why: 'The store answers about {rate} messages a second. Right now {unsaved} are confirmed to senders but only in memory.',
      interviewers: {
        ask: 'What if the server crashes before the message reaches the receiver?',
        hint: 'Write the message and each recipient inbox entry to disk first, then confirm. Resend anything unacknowledged on reconnect.',
      },
      whatIf: {
        label: 'Crash the store',
        node: 'store',
        fault: 'restart',
        opts: { downMs: 2000 },
        watch: [
          {
            when: [{ probe: { of: 'lostInCrash', node: 'store' }, atLeast: 20 }],
          },
        ],
        figs: [
          {
            probe: { of: 'lostInCrash', node: 'store' },
            label: 'confirmed, then lost',
          },
          { probe: { of: 'failing' }, label: 'messages failing' },
        ],
        facts: {
          lost: { probe: { of: 'lostInCrash', node: 'store' }, as: 'count' },
        },
        say: 'The crash lost {lost} messages senders had seen confirmed. From here the store saves to disk first, a little slower.',
      },
    },
    {
      id: 'group',
      name: 'Group fan-out',
      banner:
        'A group message must reach every member. A topic, a channel that copies it to all subscribers, fans it out.',
      setup: saveFirst,
      predict: {
        ask: 'One message, a group of five. How many deliveries?',
        choices: ['One', 'Five', 'Twenty-five'],
        answer: 1,
      },
      act: {
        label: 'Add a group of five',
        change: { kind: 'build', build: withGroup },
      },
      watch: [
        {
          when: [
            { probe: { of: 'deliveries', node: 'topic' }, atLeast: 100 },
            { probe: { of: 'arriving', node: 'topic' }, atLeast: 20 },
            { probe: { of: 'failing' }, below: 0.02 },
          ],
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'arriving', node: 'topic' }, label: 'messages sent a second' },
        { probe: { of: 'deliveries', node: 'topic' }, label: 'deliveries a second' },
        { probe: { of: 'busy', node: 'member1' }, label: 'a member busy' },
      ],
      facts: {
        sent: { probe: { of: 'arriving', node: 'topic' }, as: 'rate' },
        deliveries: { probe: { of: 'deliveries', node: 'topic' }, as: 'rate' },
        busy: { probe: { of: 'busy', node: 'member1' }, as: 'pct' },
      },
      why: '{sent} messages a second made {deliveries} deliveries a second. Each member path is only {busy} busy, but work is sends times group size.',
      interviewers: {
        ask: 'One channel per user, or one per chat?',
        hint: 'Per user is common, per chat suits very big chats. Pub/sub can drop messages, so the stored inbox stays the truth.',
      },
      whatIf: {
        label: 'Slow one member down',
        node: 'member1',
        fault: 'slow',
        opts: { factor: 30 },
        watch: [
          {
            when: [{ probe: { of: 'turnedAway', node: 'member1' }, atLeast: 5 }],
            holdMs: 2000,
          },
        ],
        figs: [
          {
            probe: { of: 'turnedAway', node: 'member1' },
            label: 'slow member refused',
          },
          {
            probe: { of: 'turnedAway', node: 'member2' },
            label: 'another member refused',
          },
          { probe: { of: 'failing' }, label: 'messages failing' },
        ],
        facts: {
          slowRefused: { probe: { of: 'turnedAway', node: 'member1' }, as: 'rate' },
          otherRefused: { probe: { of: 'turnedAway', node: 'member2' }, as: 'rate' },
          failing: { probe: { of: 'failing' }, as: 'pct' },
        },
        say: 'The slow member lost {slowRefused} deliveries a second, another lost {otherRefused}, and {failing} of sends failed. A stored inbox lets it catch up.',
      },
    },
    {
      id: 'burst',
      name: 'Absorb a burst',
      banner:
        'Busy groups send in waves. A queue, a line that holds messages, gives a wave somewhere to wait for a worker.',
      setup: withBurst,
      predict: {
        ask: 'Waves outpace the workers. What does the queue do?',
        choices: ['Grows, then drains', 'Drops everything', 'Slows the senders'],
        answer: 0,
      },
      act: {
        label: 'Add a queue and worker',
        change: { kind: 'build', build: withInbox },
      },
      watch: [
        { when: [{ probe: { of: 'waiting', node: 'inbox' }, atLeast: 100 }] },
        {
          when: [{ probe: { of: 'waiting', node: 'inbox' }, below: 10 }],
          holdMs: 500,
        },
      ],
      figs: [
        { probe: { of: 'waiting', node: 'inbox' }, label: 'messages waiting' },
        { probe: { of: 'busy', node: 'worker' }, label: 'worker busy' },
        { probe: { of: 'refused', node: 'inbox' }, label: 'turned away' },
        { probe: { of: 'failing' }, label: 'messages failing' },
      ],
      facts: {
        depth: { probe: { of: 'waiting', node: 'inbox' }, as: 'count', peak: true },
        busy: { probe: { of: 'busy', node: 'worker' }, as: 'pct', peak: true },
        turned: { probe: { of: 'refused', node: 'inbox' }, as: 'rate', peak: true },
        failing: { probe: { of: 'failing' }, as: 'pct', peak: true },
      },
      why: 'In a wave, up to {depth} messages waited and the worker hit {busy} busy. At worst {turned} a second were turned away, {failing} failed. The queue turned a spike into a wait.',
      interviewers: {
        ask: 'How does a phone find messages it missed offline?',
        hint: 'Each device remembers the newest message number it has seen, then asks for anything newer. Polling is a backstop.',
      },
      whatIf: {
        label: 'Freeze the workers',
        node: 'worker',
        fault: 'pause',
        opts: { pauseMs: 4000 },
        watch: [
          { when: [{ probe: { of: 'waiting', node: 'inbox' }, atLeast: 100 }] },
          {
            when: [
              { probe: { of: 'fault', node: 'worker', kind: 'pause' }, below: 1 },
              { probe: { of: 'waiting', node: 'inbox' }, below: 10 },
            ],
            holdMs: 500,
          },
        ],
        figs: [
          { probe: { of: 'waiting', node: 'inbox' }, label: 'messages waiting' },
          { probe: { of: 'refused', node: 'inbox' }, label: 'turned away' },
          { probe: { of: 'failing' }, label: 'messages failing' },
        ],
        facts: {
          depth: { probe: { of: 'waiting', node: 'inbox' }, as: 'count', peak: true },
          turned: { probe: { of: 'refused', node: 'inbox' }, as: 'rate', peak: true },
          failing: { probe: { of: 'failing' }, as: 'pct', peak: true },
        },
        say: 'The backlog peaked at {depth} while workers froze. At worst {turned} a second were turned away and {failing} failed. Then the queue emptied.',
      },
    },
    {
      id: 'hot-chat',
      name: 'A hot chat',
      banner:
        'History is split into shards, slices on their own stores. Each chat lives on one shard, and one chat is far busier.',
      setup: steadyBusy,
      predict: {
        ask: 'One chat takes most messages. Would more stores help?',
        choices: [
          'Yes, load spreads out',
          'No, the chat stays on one',
          'Only if bigger',
        ],
        answer: 1,
      },
      act: {
        label: 'Split into four stores',
        change: { kind: 'build', build: withHistory },
      },
      watch: [
        {
          when: [
            { probe: { of: 'hottestShard', node: 'store' }, atLeast: 0.95 },
            { probe: { of: 'coolestShard', node: 'store' }, below: 0.5 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'hottestShard', node: 'store' }, label: 'busiest store' },
        { probe: { of: 'coolestShard', node: 'store' }, label: 'quietest store' },
        { probe: { of: 'failing' }, label: 'messages failing' },
      ],
      facts: {
        hot: { probe: { of: 'hottestShard', node: 'store' }, as: 'pct' },
        cool: { probe: { of: 'coolestShard', node: 'store' }, as: 'pct' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'The busiest store ran {hot} busy, the quietest only {cool}, and {failing} of messages failed. Splitting by chat cannot split one chat.',
      interviewers: {
        ask: 'What is your partition key, and how do you tame a hot chat?',
        hint: 'Discord keyed by channel plus a time window, and busy channels still ran hot. Its write-up lists more fixes.',
      },
      whatIf: {
        label: 'Double the stores',
        node: 'store',
        patch: { shardCount: 8 },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'store', field: 'shardCount' },
                atLeast: 8,
              },
              { probe: { of: 'hottestShard', node: 'store' }, atLeast: 0.95 },
            ],
            holdMs: 3000,
          },
        ],
        figs: [
          { probe: { of: 'hottestShard', node: 'store' }, label: 'busiest store' },
          { probe: { of: 'coolestShard', node: 'store' }, label: 'quietest store' },
        ],
        facts: {
          hot: { probe: { of: 'hottestShard', node: 'store' }, as: 'pct' },
          cool: { probe: { of: 'coolestShard', node: 'store' }, as: 'pct' },
        },
        say: 'With twice as many stores, the busiest was still {hot} busy and the quietest {cool}. One chat still lives on one store.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      ring: 'store',
      banner:
        'Gateway, save first, topic, queue, shards. The hot chat is still open. Give it a few seconds to settle.',
      watch: [
        {
          when: [
            { probe: { of: 'connections', node: 'gw' }, atLeast: 100 },
            { probe: { of: 'deliveries', node: 'topic' }, atLeast: 100 },
            { probe: { of: 'hottestShard', node: 'store' }, atLeast: 0.95 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'connections', node: 'gw' }, label: 'connections open' },
        { probe: { of: 'deliveries', node: 'topic' }, label: 'deliveries a second' },
        { probe: { of: 'hottestShard', node: 'store' }, label: 'busiest store' },
        { probe: { of: 'coolestShard', node: 'store' }, label: 'quietest store' },
      ],
      facts: {
        open: { probe: { of: 'connections', node: 'gw' }, as: 'count' },
        slots: { probe: { of: 'slots', node: 'gw' }, as: 'count' },
        deliveries: { probe: { of: 'deliveries', node: 'topic' }, as: 'rate' },
        hot: { probe: { of: 'hottestShard', node: 'store' }, as: 'pct' },
        cool: { probe: { of: 'coolestShard', node: 'store' }, as: 'pct' },
      },
      why: 'Final numbers: {open} of {slots} connection slots are held, with {deliveries} deliveries a second. The busiest store is {hot} busy, the quietest {cool}, so the hot chat is left.',
      wrapUp: {
        cannotShow: [
          {
            say: 'Message order and IDs are not modelled. ByteByteGo uses sortable unique IDs, such as a counter per channel. Hello Interview does not promise strict send order and relies on the time the server received a message. The two sources take different approaches.',
            ref: BYTEBYTEGO,
          },
          {
            say: 'Presence ("online" and "last seen") is not modelled. ByteByteGo describes heartbeats, small regular signals that a phone is still there, and treats a person as offline after a stretch of silence.',
            ref: BYTEBYTEGO,
          },
          {
            say: 'Push notifications, syncing several devices, and attachments are not modelled.',
            ref: HELLO_WHATSAPP,
          },
          {
            say: 'Finding the one server that holds a recipient’s connection is not modelled. The simulator shows the load on a topic, not routing per person. Slack describes using consistent hashing (a way of assigning keys to servers so few move when servers change) for its channel servers.',
            ref: SLACK,
          },
          {
            say: 'Huge channels are not modelled. Discord fans out guild messages inside its Erlang processes, which is a different layer from delivering to each person’s inbox.',
            ref: DISCORD_ELIXIR,
          },
        ],
        reading: [
          {
            ref: HELLO_WHATSAPP,
            note: 'One author’s design, free to read; good on routing, delivery and common mistakes.',
          },
          {
            ref: BYTEBYTEGO,
            note: 'Protocols, message IDs, presence and syncing across devices.',
          },
          {
            ref: DISCORD_STORES,
            note: 'First-party account of partitioning, hot partitions and a database change.',
          },
          {
            ref: SLACK,
            note: 'An older post that describes Slack as it was then.',
          },
          {
            ref: DISCORD_ELIXIR,
            note: 'Fan-out inside very large guilds.',
          },
        ],
      },
    },
  ],
};
