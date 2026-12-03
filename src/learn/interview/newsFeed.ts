import type { Question, Ref } from './types';
import {
  startDesign,
  withBackgroundFanOut,
  withBigAccount,
  withBursts,
  withHybrid,
  withReadTimeFeed,
  withSteadyPosts,
  withWriteTimeFeed,
  SMALL_FEED_CACHE,
  withoutFaults,
  withRememberedFeeds,
} from './newsFeed.designs';

/* ------------------------------------------------------------------ *
 * "Design a news feed", the question and seven steps.
 *
 * Every claim below is checked against the engine in newsFeed.test.ts, at
 * several seeds. Copy never states a result: each `{name}` hole is a
 * reading taken when the step ticks. The sources are linked, never copied:
 * the ideas are told in our own words.
 * ------------------------------------------------------------------ */

const HELLO_FEED: Ref = {
  text: 'Hello Interview: Design a news feed',
  href: 'https://www.hellointerview.com/learn/system-design/problem-breakdowns/fb-news-feed',
};
const BYTEBYTEGO_FEED: Ref = {
  text: 'ByteByteGo: Design a news feed system',
  href: 'https://bytebytego.com/courses/system-design-interview/design-a-news-feed-system',
};
const PRIMER_TWITTER: Ref = {
  text: 'System Design Primer: Twitter timeline',
  href: 'https://github.com/donnemartin/system-design-primer/blob/master/solutions/system_design/twitter/README.md',
};
const HELLO_PREPARE: Ref = {
  text: 'Hello Interview: how to prepare',
  href: 'https://www.hellointerview.com/learn/system-design/in-a-hurry/introduction',
};

export const NEWS_FEED: Question = {
  id: 'news-feed',
  name: 'Design a news feed',
  blurb: 'Build it one piece at a time, from reading on demand to fan-out on write.',
  intro: {
    title: 'The question',
    does: [
      'Let people post.',
      'Let people follow others, one way.',
      'Show followed posts, newest first.',
    ],
    how: {
      by: { text: 'Hello Interview', href: HELLO_FEED.href },
      lines: [
        'The service is highly available. Hello Interview favours staying up over every reader seeing the very latest post.',
        "A new post may show up in followers' feeds up to about a minute late.",
        'Posting and opening a feed each take under 500 ms (half a second).',
        'It is built for about 2 billion users, and nobody is limited in how many people they follow.',
        'Likes, comments and private posts are left out. ByteByteGo also covers pictures and video served from a CDN (a network of caches near readers), and the Primer adds push notifications.',
      ],
    },
    headline: 'About 100,000 feed reads a second, by one source',
    quoted: [
      {
        by: 'ByteByteGo assumes',
        say: '10 million daily active users, and up to 5,000 friends each.',
        ref: { text: 'ByteByteGo', href: BYTEBYTEGO_FEED.href },
      },
      {
        by: 'The System Design Primer assumes',
        say: '100 million users and 500 million posts a day, so about 100,000 feed reads a second.',
        ref: { text: 'System Design Primer', href: PRIMER_TWITTER.href },
      },
    ],
    method:
      'Divide a day by 86,400 seconds to get a rate. Watch deliveries per post, the fan-out.',
    framing: {
      say: 'This teaches how busy systems behave. The simulator has no follower counts, so a huge account is a slower job.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'read-time',
      name: 'Build on read',
      banner:
        'A feed is posts from people you follow. Simplest way: build it fresh on every open.',
      predict: {
        ask: 'What fills up first as readers grow?',
        choices: ['The feed service', 'The posts database', 'The follows lookup'],
        answer: 1,
      },
      act: {
        label: 'Build the feed on read',
        change: { kind: 'build', build: withReadTimeFeed },
      },
      watch: [
        {
          when: [
            { probe: { of: 'busy', node: 'posts' }, atLeast: 0.9 },
            { probe: { of: 'failing' }, atLeast: 0.2 },
          ],
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'busy', node: 'posts' }, label: 'posts database busy' },
        { probe: { of: 'waiting', node: 'posts' }, label: 'waiting at the database' },
        { probe: { of: 'goodput' }, label: 'feeds opened well a second' },
        { probe: { of: 'failing' }, label: 'feed opens failing' },
      ],
      facts: {
        dbBusy: { probe: { of: 'busy', node: 'posts' }, as: 'pct' },
        dbWaiting: { probe: { of: 'waiting', node: 'posts' }, as: 'count' },
        goodput: { probe: { of: 'goodput' }, as: 'rate' },
        load: { probe: { of: 'load' }, as: 'rate' },
      },
      why: 'Only {goodput} of {load} feed opens came back well. The posts database was {dbBusy} busy, with {dbWaiting} waiting.',
      interviewers: {
        ask: 'Why does this break for people who follow many accounts?',
        hint: 'Each read costs more with every account followed. Hello Interview names this as the naive design flaw.',
      },
      whatIf: {
        label: 'Kill the follows lookup',
        node: 'follows',
        fault: 'crash',
        watch: [{ when: [{ probe: { of: 'failing' }, atLeast: 0.9 }] }],
        figs: [{ probe: { of: 'failing' }, label: 'feed opens failing' }],
        facts: { failing: { probe: { of: 'failing' }, as: 'pct' } },
        say: '{failing} of feed opens failed. No follows, no feed.',
      },
    },
    {
      id: 'write-time',
      name: 'Build on post',
      banner:
        'Build it when someone posts instead. Each follower gets a ready list in a feed cache, fast memory for popular answers.',
      predict: {
        ask: 'One post, four followers. How many writes?',
        choices: ['One write', 'Four writes', 'Forty writes'],
        answer: 1,
      },
      act: {
        label: 'Write posts into follower feeds',
        change: { kind: 'build', build: withWriteTimeFeed },
      },
      watch: [
        {
          when: [
            { probe: { of: 'deliveries', node: 'topic' }, atLeast: 80 },
            { probe: { of: 'hits', node: 'feed-cache' }, atLeast: 0.9 },
            { probe: { of: 'busy', node: 'posts' }, below: 0.6 },
            { probe: { of: 'failing' }, below: 0.02 },
          ],
          holdMs: 1500,
        },
      ],
      figs: [
        { probe: { of: 'arriving', node: 'topic' }, label: 'posts a second' },
        { probe: { of: 'deliveries', node: 'topic' }, label: 'feed writes a second' },
        {
          probe: { of: 'hits', node: 'feed-cache' },
          label: 'answered by the feed cache',
        },
        { probe: { of: 'busy', node: 'posts' }, label: 'posts database busy' },
      ],
      facts: {
        posts: { probe: { of: 'arriving', node: 'topic' }, as: 'rate' },
        deliveries: { probe: { of: 'deliveries', node: 'topic' }, as: 'rate' },
        hits: { probe: { of: 'hits', node: 'feed-cache' }, as: 'pct' },
        dbBusy: { probe: { of: 'busy', node: 'posts' }, as: 'pct' },
      },
      why: '{posts} posts became {deliveries} feed writes. The cache answered {hits} of reads, so the database fell to {dbBusy} busy.',
      interviewers: {
        ask: 'What did you trade away?',
        hint: 'More writes and storage, and wasted work for people who never open the app.',
      },
      whatIf: {
        label: 'Triple the posting',
        node: 'poster',
        patch: { rps: 90 },
        watch: [
          {
            when: [{ probe: { of: 'deliveries', node: 'topic' }, atLeast: 300 }],
            holdMs: 2000,
          },
        ],
        figs: [
          { probe: { of: 'arriving', node: 'topic' }, label: 'posts a second' },
          { probe: { of: 'deliveries', node: 'topic' }, label: 'feed writes a second' },
        ],
        facts: {
          postRps: { probe: { of: 'arriving', node: 'topic' }, as: 'rate' },
          deliveryRps: { probe: { of: 'deliveries', node: 'topic' }, as: 'rate' },
        },
        say: '{postRps} posts a second meant {deliveryRps} feed writes a second.',
      },
    },
    {
      id: 'background',
      name: 'In the background',
      banner:
        'A queue is a line of waiting jobs. Posts save at once, then workers write them into feeds.',
      setup: withBursts,
      predict: {
        ask: 'Posts outrun the workers. What happens to the line?',
        choices: ['It grows, then drains', 'Posts get lost', 'Readers slow down'],
        answer: 0,
      },
      act: {
        label: 'Add a queue and workers',
        change: { kind: 'build', build: withBackgroundFanOut },
      },
      watch: [
        { when: [{ probe: { of: 'waiting', node: 'fan-q' }, atLeast: 30 }] },
        { when: [{ probe: { of: 'waiting', node: 'fan-q' }, below: 3 }] },
      ],
      figs: [
        { probe: { of: 'waiting', node: 'fan-q' }, label: 'jobs waiting in the line' },
        { probe: { of: 'busy', node: 'fan-workers' }, label: 'workers busy' },
        { probe: { of: 'p99' }, label: 'slowest 1 in 100' },
        { probe: { of: 'failing' }, label: 'requests failing' },
      ],
      facts: {
        queueDepth: {
          probe: { of: 'waiting', node: 'fan-q' },
          as: 'count',
          peak: true,
        },
        queueNow: { probe: { of: 'waiting', node: 'fan-q' }, as: 'count' },
        p99: { probe: { of: 'p99' }, as: 'ms', peak: true },
      },
      why: 'The line peaked at {queueDepth} jobs and is down to {queueNow}. The slowest 1 in 100 requests took {p99} at most.',
      interviewers: {
        ask: 'What if a worker dies mid fan-out?',
        hint: 'Queues like SQS deliver at least once, so a job can run twice. Make feed writes safe to repeat.',
      },
      whatIf: {
        label: 'Stall the workers',
        node: 'fan-workers',
        fault: 'pause',
        opts: { pauseMs: 30_000 },
        watch: [
          {
            when: [
              { probe: { of: 'waiting', node: 'fan-q' }, atLeast: 100 },
              { probe: { of: 'failing' }, below: 0.02 },
            ],
          },
        ],
        figs: [
          { probe: { of: 'waiting', node: 'fan-q' }, label: 'posts still waiting' },
          { probe: { of: 'failing' }, label: 'feed opens failing' },
        ],
        facts: {
          behind: { probe: { of: 'waiting', node: 'fan-q' }, as: 'count' },
          failing: { probe: { of: 'failing' }, as: 'pct' },
        },
        say: '{behind} posts sat waiting and {failing} of requests failed. Old feeds still loaded: stale, not down.',
      },
    },
    {
      id: 'big-account',
      name: 'A huge account',
      setup: withSteadyPosts,
      banner:
        "Writing into a few feeds is fine, millions is not. A huge account's jobs take far longer.",
      predict: {
        ask: 'A huge account posts. What happens to its workers?',
        choices: [
          'Nothing, the workers cope',
          'They get swamped',
          'Readers slow down first',
        ],
        answer: 1,
      },
      act: {
        label: 'Let a huge account post',
        change: { kind: 'build', build: withBigAccount },
      },
      watch: [
        {
          when: [
            { probe: { of: 'busy', node: 'big-workers' }, atLeast: 0.9 },
            { probe: { of: 'waiting', node: 'big-q' }, atLeast: 60 },
          ],
          holdMs: 2000,
        },
      ],
      figs: [
        {
          probe: { of: 'busy', node: 'big-workers' },
          label: 'huge-account workers busy',
        },
        { probe: { of: 'waiting', node: 'big-q' }, label: 'its jobs waiting' },
        { probe: { of: 'busy', node: 'fan-workers' }, label: 'normal workers busy' },
        { probe: { of: 'p99' }, label: 'slowest 1 in 100' },
      ],
      facts: {
        workerBusy: { probe: { of: 'busy', node: 'big-workers' }, as: 'pct' },
        behind: { probe: { of: 'waiting', node: 'big-q' }, as: 'count' },
        normalBusy: { probe: { of: 'busy', node: 'fan-workers' }, as: 'pct' },
      },
      why: 'Its workers hit {workerBusy} busy with {behind} jobs piled up. Normal workers stayed at {normalBusy}.',
      interviewers: {
        ask: 'Where is the line between normal and huge?',
        hint: 'Hello Interview makes it a tuned threshold. ByteByteGo and the Primer give no number, so do not invent one.',
      },
    },
    {
      id: 'hybrid',
      name: 'Merge on read',
      banner:
        'For huge accounts, skip the fan-out. Readers merge in their latest posts on open, from a cache.',
      predict: {
        ask: "Where does the huge account's extra work land?",
        choices: [
          'On the fan-out workers',
          'A cache of its recent posts',
          'On the follows lookup',
        ],
        answer: 1,
      },
      act: {
        label: 'Merge its posts on read',
        change: { kind: 'build', build: withHybrid },
      },
      watch: [
        {
          when: [
            { probe: { of: 'hits', node: 'big-recent' }, atLeast: 0.85 },
            { probe: { of: 'busy', node: 'fan-workers' }, below: 0.7 },
            { probe: { of: 'busy', node: 'posts' }, below: 0.6 },
            { probe: { of: 'failing' }, below: 0.02 },
          ],
          holdMs: 1500,
        },
      ],
      figs: [
        { probe: { of: 'busy', node: 'fan-workers' }, label: 'fan-out workers busy' },
        {
          probe: { of: 'hits', node: 'big-recent' },
          label: 'answered by the hot cache',
        },
        { probe: { of: 'busy', node: 'posts' }, label: 'posts database busy' },
        { probe: { of: 'failing' }, label: 'feed opens failing' },
      ],
      facts: {
        workerBusy: { probe: { of: 'busy', node: 'fan-workers' }, as: 'pct' },
        hotHits: { probe: { of: 'hits', node: 'big-recent' }, as: 'pct' },
        dbBusy: { probe: { of: 'busy', node: 'posts' }, as: 'pct' },
      },
      why: 'The hot cache answered {hotHits} of reads, so the database sat at {dbBusy} busy and workers at {workerBusy}.',
      interviewers: {
        ask: 'What does a reader pay for this?',
        hint: 'Merging adds work to every feed open, as Hello Interview and the Primer note. A cache keeps it cheap.',
      },
      whatIf: {
        label: 'Restart the hot cache',
        node: 'big-recent',
        fault: 'restart',
        opts: { downMs: 2000 },
        watch: [
          { when: [{ probe: { of: 'failing' }, atLeast: 0.5 }] },
          {
            when: [
              { probe: { of: 'fault', node: 'big-recent', kind: 'restart' }, below: 1 },
              { probe: { of: 'hits', node: 'big-recent' }, atLeast: 0.85 },
              { probe: { of: 'failing' }, below: 0.02 },
            ],
          },
        ],
        figs: [
          { probe: { of: 'failing' }, label: 'feed opens failing' },
          { probe: { of: 'busy', node: 'posts' }, label: 'posts database busy' },
          {
            probe: { of: 'hits', node: 'big-recent' },
            label: 'answered by the hot cache',
          },
        ],
        facts: {
          failPeak: { probe: { of: 'failing' }, as: 'pct', peak: true },
          dbPeak: { probe: { of: 'busy', node: 'posts' }, as: 'pct', peak: true },
        },
        say: 'At worst, {failPeak} of feed opens failed while it was down. It came back empty and the database peaked at {dbPeak} busy.',
      },
    },
    {
      id: 'cold-cache',
      name: 'Cold feed cache',
      banner:
        'The feed cache makes reads cheap. Now it holds real feeds, and few of them. If it restarts, it starts empty.',
      predict: {
        ask: 'The feed cache restarts. What suffers first?',
        choices: [
          'The posts database',
          'The fan-out queue',
          'Nothing, feeds live elsewhere',
        ],
        answer: 0,
      },
      act: {
        label: 'Restart the feed cache',
        change: { kind: 'build', build: withRememberedFeeds },
      },
      watch: [
        {
          when: [
            { probe: { of: 'fault', node: 'feed-cache', kind: 'restart' }, atLeast: 1 },
          ],
        },
        {
          when: [
            { probe: { of: 'fault', node: 'feed-cache', kind: 'restart' }, below: 1 },
            { probe: { of: 'hits', node: 'feed-cache' }, atLeast: 0.85 },
            { probe: { of: 'failing' }, below: 0.02 },
          ],
          holdMs: 1000,
        },
      ],
      figs: [
        {
          probe: { of: 'hits', node: 'feed-cache' },
          label: 'answered by the feed cache',
        },
        {
          probe: { of: 'cachedKeys', node: 'feed-cache' },
          label: 'feeds in the cache',
        },
        { probe: { of: 'busy', node: 'posts' }, label: 'posts database busy' },
        { probe: { of: 'failing' }, label: 'feed opens failing' },
      ],
      facts: {
        hits: { probe: { of: 'hits', node: 'feed-cache' }, as: 'pct' },
        feeds: { probe: { of: 'cachedKeys', node: 'feed-cache' }, as: 'count' },
        dbPeak: { probe: { of: 'busy', node: 'posts' }, as: 'pct', peak: true },
        p99Peak: { probe: { of: 'p99' }, as: 'ms', peak: true },
      },
      why: 'The cache held {feeds} feeds and answered {hits} of opens once refilled. After a restart, at worst the database hit {dbPeak} busy and the slowest 1 in 100 took {p99Peak}.',
      interviewers: {
        ask: 'How do you rebuild a cold feed?',
        hint: 'The Primer keeps timelines for active users and rebuilds the rest from the database on return.',
      },
      whatIf: {
        label: 'Shrink the feed cache',
        node: 'feed-cache',
        patch: SMALL_FEED_CACHE,
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'feed-cache', field: 'cacheKeys' },
                below: 10,
              },
              { probe: { of: 'fault', node: 'feed-cache', kind: 'restart' }, below: 1 },
              { probe: { of: 'hits', node: 'feed-cache' }, below: 0.7 },
            ],
            holdMs: 5000,
          },
        ],
        figs: [
          {
            probe: { of: 'hits', node: 'feed-cache' },
            label: 'answered by the feed cache',
          },
          { probe: { of: 'busy', node: 'posts' }, label: 'posts database busy' },
          { probe: { of: 'failing' }, label: 'feed opens failing' },
        ],
        facts: {
          feeds: {
            probe: { of: 'setting', node: 'feed-cache', field: 'cacheKeys' },
            as: 'count',
          },
          hits: { probe: { of: 'hits', node: 'feed-cache' }, as: 'pct' },
          dbBusy: { probe: { of: 'busy', node: 'posts' }, as: 'pct' },
        },
        say: 'With room for {feeds} feeds the cache answered {hits} of opens. The rest hit the database, {dbBusy} busy.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Workers write posts into feeds. Huge accounts merge in on read. A cache answers most reads. Let it settle.',
      setup: withoutFaults,
      watch: [
        {
          when: [
            { probe: { of: 'hits', node: 'feed-cache' }, atLeast: 0.85 },
            { probe: { of: 'busy', node: 'posts' }, below: 0.6 },
            { probe: { of: 'busy', node: 'fan-workers' }, below: 0.7 },
            { probe: { of: 'failing' }, below: 0.02 },
          ],
          holdMs: 1500,
        },
      ],
      figs: [
        {
          probe: { of: 'hits', node: 'feed-cache' },
          label: 'answered by the feed cache',
        },
        { probe: { of: 'busy', node: 'posts' }, label: 'posts database busy' },
        { probe: { of: 'busy', node: 'fan-workers' }, label: 'fan-out workers busy' },
        { probe: { of: 'failing' }, label: 'requests failing' },
      ],
      facts: {
        hits: { probe: { of: 'hits', node: 'feed-cache' }, as: 'pct' },
        dbBusy: { probe: { of: 'busy', node: 'posts' }, as: 'pct' },
        workerBusy: { probe: { of: 'busy', node: 'fan-workers' }, as: 'pct' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'The cache answers {hits} of opens. The database is {dbBusy} busy, workers {workerBusy}, and {failing} of requests fail.',
      wrapUp: {
        cannotShow: [
          {
            say: 'Ranking and personalization are not modelled. The sources keep the feed newest first on purpose; real feeds rank.',
            ref: BYTEBYTEGO_FEED,
          },
          {
            say: 'Paging with cursors is not modelled, nor are ordering races such as a reply arriving before the post it answers. Hello Interview uses timestamps as cursors and the Primer describes the reply case.',
            ref: HELLO_FEED,
          },
          {
            say: 'Per-account follower counts and who follows whom are not modelled. Fan-out here is set by the subscriber lines drawn on the canvas, and the follows lookup is only a lookup with a cost.',
            ref: PRIMER_TWITTER,
          },
          {
            say: 'Push notifications are not modelled. A worker stands in; phone alerts and email are not sent.',
            ref: PRIMER_TWITTER,
          },
          {
            say: 'Mutes, privacy filtering, pictures and video served from a CDN, and like and reply counters are not modelled.',
            ref: BYTEBYTEGO_FEED,
          },
          {
            say: 'A viral post that overloads one cache node is not shown, because here one cache sees every read. ByteByteGo suggests consistent hashing (a way to spread keys over cache nodes) and Hello Interview suggests copies of the cache behind a balancer. The engine shows hot keys, not the hashing.',
            ref: HELLO_FEED,
          },
        ],
        reading: [
          {
            ref: HELLO_FEED,
            note: "Naive design to fan-out, the hybrid threshold and replicated hot caches. One author's design.",
          },
          {
            ref: BYTEBYTEGO_FEED,
            note: 'Publishing and building flows, a push versus pull table, and five cache tiers.',
          },
          {
            ref: PRIMER_TWITTER,
            note: 'Worked estimates, the fan-out service, skipping fan-out for big accounts and caches for active users only.',
          },
        ],
      },
    },
  ],
};
