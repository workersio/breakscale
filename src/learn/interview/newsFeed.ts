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
      'Let someone publish a post.',
      'Let someone follow other people, one direction: you see their posts, they do not see yours.',
      'Show a feed of the posts of the people you follow, newest first, and let you page through it.',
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
    quoted: [
      {
        by: 'ByteByteGo assumes',
        say: '10 million daily active users, and up to 5,000 friends each. It does not work out reads and writes per second.',
        ref: { text: 'ByteByteGo', href: BYTEBYTEGO_FEED.href },
      },
      {
        by: 'Hello Interview assumes',
        say: 'about 200 post IDs kept ready per user, at about 10 bytes each. That is about 2 KB a user, so about 4 TB for 2 billion users. Its point: keeping IDs, not whole posts, is cheap.',
        ref: { text: 'Hello Interview', href: HELLO_FEED.href },
      },
      {
        by: 'The System Design Primer assumes',
        say: '100 million active users, 500 million posts a day and an average of 10 followers per post, so about 5 billion deliveries a day. That is about 6,000 posts a second, about 60,000 deliveries a second and about 100,000 feed reads a second. These are its own twitter-shaped numbers, not a measure of any real product.',
        ref: { text: 'System Design Primer', href: PRIMER_TWITTER.href },
      },
    ],
    method:
      'To get a rate, divide what happens in a day by 86,400, the seconds in a day. To size storage, multiply rows per user by bytes per row. All three sources agree reads far outnumber posts, and that the number to watch is deliveries per post (the fan-out).',
    framing: {
      say: 'This path teaches how systems behave when they get busy. Interview practice is a bonus: Hello Interview says entry-level roles usually do not include a system design interview. One limit to know up front: the simulator has no per-account follower count, so "an account with a million followers" is drawn as a bigger job on its own path, not as data.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'read-time',
      name: 'Build on read',
      banner:
        'A feed is the list of posts from people you follow. The simplest way: when you open the app, look up who you follow, fetch each of their latest posts and sort them. The simulator does not run one query per followed account, so we stand in for that by making the posts database read slower. Then we run it with lots of readers.',
      predict: {
        ask: 'Which part fills up first as readers grow?',
        choices: ['The feed service', 'The posts database', 'The follows lookup'],
        answer: 1,
      },
      act: {
        label: 'Add the follows lookup and the posts database',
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
        { probe: { of: 'busy', node: 'posts' }, label: 'posts database full' },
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
      why: 'The posts database was {dbBusy} full with {dbWaiting} requests waiting. Only {goodput} of {load} feed opens a second came back well.',
      interviewers: {
        ask: 'Why does this stop working for someone who follows a lot of people?',
        hint: 'The cost of one read grows with the number of accounts followed. That is the weakness Hello Interview points at in its naive design.',
      },
      whatIf: {
        label: 'What if the follows lookup goes down?',
        node: 'follows',
        fault: 'crash',
        watch: [{ when: [{ probe: { of: 'failing' }, atLeast: 0.9 }] }],
        figs: [{ probe: { of: 'failing' }, label: 'feed opens failing' }],
        facts: { failing: { probe: { of: 'failing' }, as: 'pct' } },
        say: 'With the follows lookup down, {failing} of feed opens failed. You cannot build a feed without knowing who to read.',
      },
    },
    {
      id: 'write-time',
      name: 'Build on post',
      banner:
        'Instead of building the feed on every read, build it on every post. Each follower gets a ready-made list of post IDs, called a feed cache (a fast memory that keeps answers ready). Reading a feed is now one lookup. The price: one post becomes many writes. We draw four followers, and the follows lookup tells us who they are.',
      predict: {
        ask: 'A post is written into the feeds of four followers. How many writes does one post cause?',
        choices: ['One write', 'Four writes', 'Forty writes'],
        answer: 1,
      },
      act: {
        label: 'Write each post into every follower feed',
        change: { kind: 'build', build: withWriteTimeFeed },
      },
      watch: [
        {
          when: [
            { probe: { of: 'deliveries', node: 'topic' }, atLeast: 100 },
            { probe: { of: 'hits', node: 'feed-cache' }, atLeast: 0.9 },
            { probe: { of: 'busy', node: 'posts' }, below: 0.6 },
            { probe: { of: 'failing' }, below: 0.02 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'arriving', node: 'topic' }, label: 'posts a second' },
        { probe: { of: 'deliveries', node: 'topic' }, label: 'feed writes a second' },
        {
          probe: { of: 'hits', node: 'feed-cache' },
          label: 'answered by the feed cache',
        },
        { probe: { of: 'busy', node: 'posts' }, label: 'posts database full' },
      ],
      facts: {
        posts: { probe: { of: 'arriving', node: 'topic' }, as: 'rate' },
        deliveries: { probe: { of: 'deliveries', node: 'topic' }, as: 'rate' },
        hits: { probe: { of: 'hits', node: 'feed-cache' }, as: 'pct' },
        dbBusy: { probe: { of: 'busy', node: 'posts' }, as: 'pct' },
      },
      why: 'Each second {posts} posts became {deliveries} writes into follower feeds. Feed reads were answered {hits} from the cache and the posts database fell to {dbBusy} full.',
      interviewers: {
        ask: 'What did you trade away?',
        hint: 'More writes and more storage, plus wasted work for people who never open the app. ByteByteGo and Hello Interview both say so.',
      },
      whatIf: {
        label: 'What if people post three times as often?',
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
        say: 'At {postRps} posts a second the feed stores took {deliveryRps} writes a second.',
      },
    },
    {
      id: 'background',
      name: 'In the background',
      banner:
        'A queue is a line of jobs waiting. The post is saved and the poster sees "posted" right away. Workers (programs that take jobs from the line) then write into followers\' feeds. Notifications ride the same line, with a worker standing in for the sender: the simulator sends no phone alerts. Posts now arrive in bursts.',
      setup: withBursts,
      predict: {
        ask: 'Posts suddenly arrive faster than the workers can fan them out. What happens to the line?',
        choices: ['It grows, then drains', 'Posts get lost', 'Readers slow down'],
        answer: 0,
      },
      act: {
        label: 'Put a queue and workers between the post and the feeds',
        change: { kind: 'build', build: withBackgroundFanOut },
      },
      watch: [
        { when: [{ probe: { of: 'waiting', node: 'fan-q' }, atLeast: 30 }] },
        { when: [{ probe: { of: 'waiting', node: 'fan-q' }, below: 3 }] },
      ],
      figs: [
        { probe: { of: 'waiting', node: 'fan-q' }, label: 'jobs waiting in the line' },
        { probe: { of: 'busy', node: 'fan-workers' }, label: 'workers full' },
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
      why: 'The line peaked at {queueDepth} jobs waiting and is down to {queueNow} now. The slowest 1 in 100 requests, anywhere in the system, never took more than {p99}.',
      interviewers: {
        ask: 'What if a worker dies halfway through a fan-out?',
        hint: 'Queues like the one Hello Interview names (SQS) deliver at least once, so a job can run twice. Make a feed write safe to repeat.',
      },
      whatIf: {
        label: 'What if the workers stall?',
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
        say: 'With the workers stalled, {behind} posts were still waiting, and {failing} of requests failed. Readers could still read their older feeds, so the feed was stale, not down. That is the trade the sources make: staying up over being fresh.',
      },
    },
    {
      id: 'big-account',
      name: 'A huge account',
      setup: withSteadyPosts,
      banner:
        'Writing a post into a few feeds is fine. Writing it into millions is not. The simulator has no follower counts, so we stand in for a huge account with a second path whose every job takes far longer, as if it were writing into millions of feeds. The burst of posts from before is over.',
      predict: {
        ask: 'A huge account posts. What happens to the workers doing its fan-out?',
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
          label: 'huge-account workers full',
        },
        { probe: { of: 'waiting', node: 'big-q' }, label: 'its jobs waiting' },
        { probe: { of: 'busy', node: 'fan-workers' }, label: 'normal workers full' },
        { probe: { of: 'p99' }, label: 'slowest 1 in 100' },
      ],
      facts: {
        workerBusy: { probe: { of: 'busy', node: 'big-workers' }, as: 'pct' },
        behind: { probe: { of: 'waiting', node: 'big-q' }, as: 'count' },
        normalBusy: { probe: { of: 'busy', node: 'fan-workers' }, as: 'pct' },
      },
      why: "The huge account's workers were {workerBusy} full with {behind} jobs piled up behind them, while the normal workers stayed at {normalBusy}. One big fan-out can hold a whole pool of workers.",
      interviewers: {
        ask: 'Where is the line between a normal account and a huge one?',
        hint: 'Hello Interview makes it a threshold you tune and choose per account. ByteByteGo says "celebrities and many followers" with no number, and the Primer gives none. Do not invent one.',
      },
    },
    {
      id: 'hybrid',
      name: 'Merge on read',
      banner:
        "The fix many designs use: for huge accounts, do not fan out at all. Readers fetch the huge account's latest posts when they open the feed and merge them in. Those few posts are read by nearly everyone, so we keep them in a cache of their own.",
      predict: {
        ask: 'We stop fanning out for the huge account. Where does its extra work land?',
        choices: [
          'On the fan-out workers',
          'On a cache of its recent posts',
          'On the follows lookup',
        ],
        answer: 1,
      },
      act: {
        label: 'Skip the fan-out and merge its posts on read',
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
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'busy', node: 'fan-workers' }, label: 'fan-out workers full' },
        {
          probe: { of: 'hits', node: 'big-recent' },
          label: 'answered by the hot cache',
        },
        { probe: { of: 'busy', node: 'posts' }, label: 'posts database full' },
        { probe: { of: 'failing' }, label: 'feed opens failing' },
      ],
      facts: {
        workerBusy: { probe: { of: 'busy', node: 'fan-workers' }, as: 'pct' },
        hotHits: { probe: { of: 'hits', node: 'big-recent' }, as: 'pct' },
        dbBusy: { probe: { of: 'busy', node: 'posts' }, as: 'pct' },
      },
      why: 'With the merge on read, the fan-out workers are {workerBusy} full. The hot cache of the huge account answered {hotHits} of reads, so the posts database sat at {dbBusy} full.',
      interviewers: {
        ask: 'What does a reader pay for this, and what do you do about it?',
        hint: "Both Hello Interview and the Primer merge the huge account's posts in at read time, which adds work to every feed open. A cache keeps that work cheap.",
      },
      whatIf: {
        label: 'What if that hot cache restarts?',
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
          { probe: { of: 'busy', node: 'posts' }, label: 'posts database full' },
          {
            probe: { of: 'hits', node: 'big-recent' },
            label: 'answered by the hot cache',
          },
        ],
        facts: {
          failPeak: { probe: { of: 'failing' }, as: 'pct', peak: true },
          dbPeak: { probe: { of: 'busy', node: 'posts' }, as: 'pct', peak: true },
        },
        say: 'In this design every feed open goes through that cache, so while it was down up to {failPeak} of feed opens failed. It came back empty, and the posts database peaked at {dbPeak} full until the cache filled again.',
      },
    },
    {
      id: 'cold-cache',
      name: 'A cold feed cache',
      banner:
        'The feed cache is what makes reads cheap. Until now it answered a fixed share of reads. Now it holds real feeds, a limited number of them, each kept for a short time, so its hit rate is measured. If it restarts it is empty, and every reader sends the slow rebuild to the database at once.',
      predict: {
        ask: 'The feed cache will restart. Which part suffers first?',
        choices: [
          'The posts database',
          'The fan-out queue',
          'Nothing, feeds are stored elsewhere',
        ],
        answer: 0,
      },
      act: {
        label: 'Make the feed cache remember real feeds, then restart it',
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
          holdMs: 2000,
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
        { probe: { of: 'busy', node: 'posts' }, label: 'posts database full' },
        { probe: { of: 'failing' }, label: 'feed opens failing' },
      ],
      facts: {
        hits: { probe: { of: 'hits', node: 'feed-cache' }, as: 'pct' },
        feeds: { probe: { of: 'cachedKeys', node: 'feed-cache' }, as: 'count' },
        dbPeak: { probe: { of: 'busy', node: 'posts' }, as: 'pct', peak: true },
        p99Peak: { probe: { of: 'p99' }, as: 'ms', peak: true },
      },
      why: 'The feed cache held up to {feeds} remembered feeds and answered {hits} of feed opens once it had refilled. When it restarted it came back empty, so the posts database, the part behind it, peaked at {dbPeak} full and the slowest 1 in 100 requests took up to {p99Peak}.',
      interviewers: {
        ask: 'How do you rebuild a cold feed?',
        hint: 'The Primer keeps timelines only for active users and rebuilds the rest from the database when they return, keeping only a few hundred entries each.',
      },
      whatIf: {
        label: 'What if the feed cache can only hold a few feeds?',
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
          { probe: { of: 'busy', node: 'posts' }, label: 'posts database full' },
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
        say: 'With room for only {feeds} feeds the cache answered {hits} of feed opens, and the posts database was {dbBusy} full. A limited cache keeps only the feeds read most, and the rest go to the database.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Posts are saved once and written into follower feeds by background workers. A huge account is merged in at read time through a hot cache, and a cache of ready feeds answers most reads. Give it a few seconds to settle.',
      setup: withoutFaults,
      watch: [
        {
          when: [
            { probe: { of: 'hits', node: 'feed-cache' }, atLeast: 0.85 },
            { probe: { of: 'busy', node: 'posts' }, below: 0.6 },
            { probe: { of: 'busy', node: 'fan-workers' }, below: 0.7 },
            { probe: { of: 'failing' }, below: 0.02 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        {
          probe: { of: 'hits', node: 'feed-cache' },
          label: 'answered by the feed cache',
        },
        { probe: { of: 'busy', node: 'posts' }, label: 'posts database full' },
        { probe: { of: 'busy', node: 'fan-workers' }, label: 'fan-out workers full' },
        { probe: { of: 'failing' }, label: 'requests failing' },
      ],
      facts: {
        hits: { probe: { of: 'hits', node: 'feed-cache' }, as: 'pct' },
        dbBusy: { probe: { of: 'busy', node: 'posts' }, as: 'pct' },
        workerBusy: { probe: { of: 'busy', node: 'fan-workers' }, as: 'pct' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'Final numbers: the feed cache answers {hits} of feed opens, the posts database is {dbBusy} full, the fan-out workers are {workerBusy} full, and {failing} of requests fail.',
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
