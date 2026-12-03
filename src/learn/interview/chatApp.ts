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
      'Let people send a message to one person or to a small group.',
      'Show the message to everyone in the chat who is online, straight away.',
      'Keep the message for anyone who is offline, so they get it when they return.',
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
        say: '200 million active users sending about 20 messages a day each, which is about 4 billion messages a day, about 40,000 a second, and about 100,000 writes a second once group fan-out is counted. At 1 billion users with about 200 million connected, and 1 to 2 million connections per server, you need hundreds of chat servers.',
        ref: { text: 'Hello Interview', href: HELLO_WHATSAPP.href },
      },
      {
        by: 'ByteByteGo assumes',
        say: 'About 50 million daily users, one-to-one chats plus groups of up to 100, text only, history kept for ever, and roughly 10 GB of memory for every million open connections.',
        ref: { text: 'ByteByteGo', href: BYTEBYTEGO.href },
      },
    ],
    method:
      'To get a rate, divide what happens in a day by 86,400, the seconds in a day. Both sources cap groups near 100, so neither covers a channel with a million members. All of these are teaching figures, not facts about any real product.',
    framing: {
      say: 'This path teaches how systems behave when they get busy. Interview practice is a bonus: Hello Interview says entry-level roles usually do not include a system design interview.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'connections',
      name: 'Open connections',
      banner:
        'A normal web request asks a question and gets one answer. Chat needs the server to push a message to you at any moment, so each person keeps a connection (a line that stays open) to a gateway (the front door that holds them). A WebSocket is that kind of connection, and each one takes up a slot for as long as it is held.',
      predict: {
        ask: 'More and more people connect. Which runs out first?',
        choices: [
          "The chat service's processing power",
          'Open connection slots on the gateway',
          'Space to store messages',
        ],
        answer: 1,
      },
      act: {
        label: `Send ${BUSY_RPS} new connections a second`,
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
        { probe: { of: 'busy', node: 'chat' }, label: 'chat service full' },
      ],
      facts: {
        open: { probe: { of: 'connections', node: 'gw' }, as: 'count', peak: true },
        slots: { probe: { of: 'slots', node: 'gw' }, as: 'count' },
        refused: { probe: { of: 'turnedAway', node: 'gw' }, as: 'rate', peak: true },
        chatBusy: { probe: { of: 'busy', node: 'chat' }, as: 'pct', peak: true },
      },
      why: 'At the peak, {open} of {slots} connection slots were held and {refused} new connections a second were refused, while the chat service was never more than {chatBusy} full. The gateway ran out of slots, not the processing power behind it.',
      interviewers: {
        ask: 'Why not just have phones ask the server for new messages every few seconds?',
        hint: 'Both sources point out that most of those requests come back empty. Long polling cuts that, but the sender and receiver can land on different servers and dropped connections are hard to notice. Polling is still useful as a backstop.',
      },
      whatIf: {
        label: 'What if each connection is held for less time?',
        node: 'gw',
        patch: { connectionMs: 3000 },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'gw', field: 'connectionMs' },
                below: 4000,
              },
              { probe: { of: 'turnedAway', node: 'gw' }, below: 1 },
              { probe: { of: 'connections', node: 'gw' }, below: 300 },
            ],
            holdMs: 3000,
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
        say: 'Holding each connection for only {hold}, the same flow of people took {open} of {slots} slots and {refused} connections a second were refused. Slots in use are the connection rate times how long each is held.',
      },
    },
    {
      id: 'save-first',
      name: 'Save before sent',
      banner:
        'When you press send, the app shows a tick. That tick should mean the message is safely stored, not just received. We add a message store behind the chat service. This one is the fast kind: it answers "saved" as soon as the message is in memory, and writes it to disk a moment later.',
      setup: calmDown,
      predict: {
        ask: 'This store answers "saved" before it writes to disk. At any moment, how many confirmed messages live only in memory?',
        choices: [
          'None, they are all on disk already',
          'Some, confirmed to the sender but in memory only',
          'All of them, nothing is ever written',
        ],
        answer: 1,
      },
      act: {
        label: 'Add a store that answers before it saves',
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
      why: 'The store answers about {rate} messages a second. Right now {unsaved} of them have been confirmed to their senders but live only in memory, not on disk.',
      interviewers: {
        ask: 'What if the server crashes after storing a message but before it reaches the receiver?',
        hint: 'Hello Interview writes the message and an inbox entry for each recipient to disk first, then tells the sender, then pushes best effort. The receiving app acknowledges, and anything unacknowledged is sent again on reconnect.',
      },
      whatIf: {
        label: 'What if the store crashes now?',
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
        say: 'The crash lost {lost} messages that senders had already seen confirmed. A store that writes to disk before it answers loses none of them, and that is the kind we use from here on. The price is a slower answer.',
      },
    },
    {
      id: 'group',
      name: 'Fan out to a group',
      banner:
        'Now the store saves to disk before it answers. Send one message to a group and every member must receive it, so one send becomes many deliveries. A pub/sub topic (a channel that hands a copy of each message to everyone subscribed) does that work here, with five members in this group.',
      setup: saveFirst,
      predict: {
        ask: 'One message is sent to a group of five people. How many deliveries is that?',
        choices: ['One', 'Five', 'Twenty-five'],
        answer: 1,
      },
      act: {
        label: 'Add a group topic and five members',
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
        { probe: { of: 'busy', node: 'member1' }, label: 'a member full' },
      ],
      facts: {
        sent: { probe: { of: 'arriving', node: 'topic' }, as: 'rate' },
        deliveries: { probe: { of: 'deliveries', node: 'topic' }, as: 'rate' },
        busy: { probe: { of: 'busy', node: 'member1' }, as: 'pct' },
      },
      why: '{sent} messages a second went in and the topic made {deliveries} deliveries a second, one for every member. Each member path is only {busy} full, but total delivery work is the send rate times the size of the group.',
      interviewers: {
        ask: 'Do you publish on one channel per user, or one per chat?',
        hint: 'Hello Interview prefers a channel per user, and switches to a channel per chat for very large chats (its example cut-off is 25 people). It also notes pub/sub can drop a message if nobody is listening, so the stored inbox stays the source of truth.',
      },
      whatIf: {
        label: 'What if one member falls behind?',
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
        say: 'The slow member lost {slowRefused} deliveries a second at its own door. Another member lost {otherRefused} a second, and {failing} of sends failed. One slow reader hurts only itself, and it is why a stored inbox matters: the lost deliveries can be fetched later.',
      },
    },
    {
      id: 'burst',
      name: 'Absorb a burst',
      banner:
        'A busy group sends in short waves, much faster than the members can take for a moment. A queue (a line that holds messages until a worker is ready) and a worker (a program that takes messages off it one by one) give the burst somewhere to wait. The group topic sits behind them.',
      setup: withBurst,
      predict: {
        ask: 'Waves of messages arrive faster than the workers can deliver them. What does the queue do?',
        choices: [
          'It grows, then drains',
          'It drops everything',
          'It slows the senders down',
        ],
        answer: 0,
      },
      act: {
        label: 'Add an inbox queue and a delivery worker',
        change: { kind: 'build', build: withInbox },
      },
      watch: [
        { when: [{ probe: { of: 'waiting', node: 'inbox' }, atLeast: 100 }] },
        {
          when: [{ probe: { of: 'waiting', node: 'inbox' }, below: 10 }],
          holdMs: 1000,
        },
      ],
      figs: [
        { probe: { of: 'waiting', node: 'inbox' }, label: 'messages waiting' },
        { probe: { of: 'busy', node: 'worker' }, label: 'worker full' },
        { probe: { of: 'refused', node: 'inbox' }, label: 'turned away' },
        { probe: { of: 'failing' }, label: 'messages failing' },
      ],
      facts: {
        depth: { probe: { of: 'waiting', node: 'inbox' }, as: 'count', peak: true },
        busy: { probe: { of: 'busy', node: 'worker' }, as: 'pct', peak: true },
        turned: { probe: { of: 'refused', node: 'inbox' }, as: 'rate', peak: true },
        failing: { probe: { of: 'failing' }, as: 'pct', peak: true },
      },
      why: 'In a wave, up to {depth} messages were waiting at once. The worker climbed to {busy} full and the queue then drained. At worst it turned away {turned} messages a second and {failing} of sends failed. The queue turned a spike into a short wait.',
      interviewers: {
        ask: 'How does a phone find the messages it missed while it was offline?',
        hint: 'ByteByteGo has each device remember the highest message ID it has seen and ask for anything newer. Hello Interview uses a per-user sequence number and polls as a backstop. Push notifications to a phone go through a third-party service, which is not modelled here.',
      },
      whatIf: {
        label: 'What if the delivery workers freeze for a few seconds?',
        node: 'worker',
        fault: 'pause',
        opts: { pauseMs: 6000 },
        watch: [
          { when: [{ probe: { of: 'waiting', node: 'inbox' }, atLeast: 150 }] },
          {
            when: [
              { probe: { of: 'fault', node: 'worker', kind: 'pause' }, below: 1 },
              { probe: { of: 'waiting', node: 'inbox' }, below: 10 },
            ],
            holdMs: 1000,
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
        say: 'While the workers were frozen the backlog reached {depth}. At worst the queue turned away {turned} messages a second and {failing} of sends failed. Once they woke, the queue worked through the backlog and emptied.',
      },
    },
    {
      id: 'hot-chat',
      name: 'History and a hot chat',
      banner:
        'Message history is huge, so it is split across several stores, and each chat always goes to the same one. A shard (one slice of the data, kept on its own store) holds a share of the chats. Now one chat is far busier than the rest.',
      setup: steadyBusy,
      predict: {
        ask: 'History is in four stores, and one chat takes most of the messages. Would a fifth store help?',
        choices: [
          'Yes, the load spreads out',
          'No, the busy chat still lives on one store',
          'Only if the new store is bigger',
        ],
        answer: 1,
      },
      act: {
        label: 'Split history into four stores',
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
      why: 'The busiest store ran {hot} full while the quietest ran only {cool}, and {failing} of messages failed. Splitting by chat spreads many chats, but it cannot split one chat.',
      interviewers: {
        ask: 'What is your partition key, and how do you stop one busy chat becoming a hot partition?',
        hint: 'Discord keyed history by channel plus a window of time, and busy channels still became hot partitions. Its write-up lists fixes beyond the key, such as combining duplicate reads and changing the database. See the reading list.',
      },
      whatIf: {
        label: 'What if we double the number of stores?',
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
        say: 'With twice as many stores the busiest was still {hot} full and the quietest only {cool}. One chat still lives on one store, so more stores spread the others and leave the hot one alone.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'People connect through a gateway, each message is saved to disk before it is confirmed, a topic fans it out to the group, a queue absorbs the waves, and history is split by chat. The hot chat is the problem left open. Give it a few seconds to settle.',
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
      why: 'Final numbers: {open} of {slots} connection slots are held and the topic makes {deliveries} deliveries a second. The busiest history store is {hot} full and the quietest {cool}, so the hot chat is the part left to solve.',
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
