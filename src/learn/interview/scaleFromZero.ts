import type { Question, Ref } from './types';
import {
  startDesign,
  withCache,
  withCopies,
  withEverything,
  withGrowth,
  withMoreWeb,
  withQueue,
  withSiteQuiet,
  withUploads,
  withUploadsQuiet,
  withVisitors,
  withWrites,
} from './scaleFromZero.designs';

/* ------------------------------------------------------------------ *
 * "Scale from zero to millions of users", the question and seven steps.
 *
 * The ladder is the one both free sources teach: start with the simplest
 * thing, run it, find what gives out, add one piece, repeat. Every claim is
 * checked against the engine in scaleFromZero.test.ts at several seeds, and
 * copy never states a result: each `{name}` hole is read when a step ticks.
 * ------------------------------------------------------------------ */

const BYTEBYTEGO: Ref = {
  text: 'ByteByteGo: Scale from zero to millions of users',
  href: 'https://bytebytego.com/courses/system-design-interview/scale-from-zero-to-millions-of-users',
};
const PRIMER_AWS: Ref = {
  text: 'System Design Primer: Design a system that scales to millions of users on AWS',
  href: 'https://github.com/donnemartin/system-design-primer/blob/master/solutions/system_design/scaling_aws/README.md',
};
const PRIMER: Ref = {
  text: 'System Design Primer',
  href: 'https://github.com/donnemartin/system-design-primer',
};
const HELLO_CACHING: Ref = {
  text: 'Hello Interview: Caching',
  href: 'https://www.hellointerview.com/learn/system-design/core-concepts/caching',
};
const HELLO_PREPARE: Ref = {
  text: 'Hello Interview: how to prepare',
  href: 'https://www.hellointerview.com/learn/system-design/in-a-hurry/introduction',
};

export const SCALE_FROM_ZERO: Question = {
  id: 'scale-from-zero',
  name: 'Scale from zero to millions of users',
  blurb:
    'Start with one web server and a database, and add a piece only when a run shows why.',
  intro: {
    title: 'The question',
    does: [
      'Start with one visitor and keep working as more arrive.',
      'Find what gives out first.',
      'Fix it, then look again.',
    ],
    headline: '10 million users, about 40,000 reads a second',
    how: {
      by: { text: 'System Design Primer', href: PRIMER_AWS.href },
      lines: [
        'This question has no one product, so the sources set no latency or uptime target. Our goal is to stay up and keep answering as load grows.',
        'The Primer frames it as scaling from 1 user to tens of millions: measure, find the bottleneck, fix it, and repeat.',
        'ByteByteGo ends its chapter on the same idea: scaling a system is an iterative process.',
      ],
    },
    quoted: [
      {
        by: 'The System Design Primer assumes',
        say: '10 million users, 100 reads for every write, about 40,000 reads and 400 writes a second.',
        ref: { text: 'System Design Primer', href: PRIMER_AWS.href },
      },
      {
        by: 'ByteByteGo assumes',
        say: 'a CDN (caches near visitors) cuts 120 ms to 30 ms. A teaching example, not measured.',
        ref: { text: 'ByteByteGo', href: BYTEBYTEGO.href },
      },
    ],
    method:
      'Divide a month of traffic by its seconds to get a rate. Reads outnumber writes.',
    framing: {
      say: 'This path teaches how busy systems behave. Interview practice is a bonus.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'web-and-db',
      name: 'Web and database',
      banner:
        'We split the site in two: a web server answers visitors, a database keeps their data. Now send a crowd.',
      predict: {
        ask: 'We send 600 visitors a second. What gives out first?',
        choices: ['The web server', 'The database', 'Neither, it copes'],
        answer: 0,
      },
      act: {
        label: 'Send 600 visitors a second',
        change: { kind: 'build', build: withVisitors },
      },
      watch: [
        {
          when: [
            { probe: { of: 'busy', node: 'web' }, atLeast: 0.9 },
            { probe: { of: 'failing' }, atLeast: 0.3 },
          ],
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'busy', node: 'web' }, label: 'web server busy' },
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        { probe: { of: 'failing' }, label: 'visits failing' },
        { probe: { of: 'goodput' }, label: 'answered a second' },
      ],
      facts: {
        first: { first: true },
        webBusy: { probe: { of: 'busy', node: 'web' }, as: 'pct' },
        dbBusy: { probe: { of: 'busy', node: 'db' }, as: 'pct' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        offeredRps: { probe: { of: 'load' }, as: 'rate' },
      },
      why: 'The {first} filled up first. It was {webBusy} busy, the database only {dbBusy}, and {failing} of visits failed. Just {goodputRps} of {offeredRps} a second got answered.',
      interviewers: {
        ask: 'Scale up or scale out, and why?',
        hint: 'A bigger machine is simple but has a ceiling and one point of failure. More machines is how big systems grow.',
      },
      whatIf: {
        label: 'Buy a bigger web server',
        node: 'web',
        ring: 'db',
        patch: { capacity: 30 },
        watch: [
          {
            when: [
              { probe: { of: 'busy', node: 'db' }, atLeast: 0.9 },
              { probe: { of: 'failing' }, atLeast: 0.2 },
            ],
            holdMs: 2000,
          },
        ],
        figs: [
          { probe: { of: 'busy', node: 'web' }, label: 'web server busy' },
          { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
          { probe: { of: 'failing' }, label: 'visits failing' },
        ],
        facts: {
          dbBusy: { probe: { of: 'busy', node: 'db' }, as: 'pct' },
          failing: { probe: { of: 'failing' }, as: 'pct' },
        },
        say: 'The database became the limit: {dbBusy} busy, and {failing} of visits still failed. Bigger machines only move the problem.',
      },
    },
    {
      id: 'many-web',
      name: 'Many web servers',
      banner:
        'A load balancer shares visitors between servers. Any copy can answer anyone. Add three and look again.',
      predict: {
        ask: 'With three web servers, does it keep up?',
        choices: ['Yes, fixed', 'No, the database now limits', 'It gets worse'],
        answer: 1,
      },
      act: {
        label: 'Add a balancer and three servers',
        change: { kind: 'build', build: withMoreWeb },
      },
      watch: [
        {
          when: [
            { probe: { of: 'busy', node: 'db' }, atLeast: 0.9 },
            { probe: { of: 'arriving', node: 'db' }, atLeast: 300 },
            { probe: { of: 'failing' }, atLeast: 0.2 },
          ],
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        { probe: { of: 'arriving', node: 'db' }, label: 'reaching the database' },
        { probe: { of: 'failing' }, label: 'visits failing' },
      ],
      facts: {
        dbArr: { probe: { of: 'arriving', node: 'db' }, as: 'rate' },
        dbDone: { probe: { of: 'served', node: 'db' }, as: 'rate' },
        dbBusy: { probe: { of: 'busy', node: 'db' }, as: 'pct' },
      },
      why: 'The database got {dbArr} requests a second and finished {dbDone}, so it was {dbBusy} busy. More servers sent more work, not more capacity.',
      interviewers: {
        ask: 'What does stateless mean?',
        hint: 'No session data lives in the server. It sits in a shared store, so any copy can serve anyone. The simulator does not model sessions.',
      },
    },
    {
      id: 'cache',
      name: 'A cache',
      banner:
        'A cache is fast memory for popular answers. If most visitors ask for the same things, the database rarely gets asked.',
      predict: {
        ask: "With a cache, what happens to the database's load?",
        choices: ['Stays the same', 'It falls a lot', 'It doubles'],
        answer: 1,
      },
      act: {
        label: 'Add a cache',
        change: { kind: 'build', build: withCache },
      },
      watch: [
        {
          when: [
            { probe: { of: 'hits', node: 'cache' }, atLeast: 0.7 },
            { probe: { of: 'failing' }, below: 0.02 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'hits', node: 'cache' }, label: 'answered by the cache' },
        { probe: { of: 'arriving', node: 'db' }, label: 'reaching the database' },
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        { probe: { of: 'failing' }, label: 'visits failing' },
      ],
      facts: {
        hit: { probe: { of: 'hits', node: 'cache' }, as: 'pct' },
        dbArr: { probe: { of: 'arriving', node: 'db' }, as: 'rate' },
        cacheArr: { probe: { of: 'arriving', node: 'cache' }, as: 'rate' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'The cache answered {hit} of requests, so the database saw {dbArr} a second, not {cacheArr}. {failing} of visits failed.',
      interviewers: {
        ask: 'How long do you keep an answer?',
        hint: 'Too short and the database gets hit often. Too long and answers go stale. When full, drop the least recently used.',
      },
      whatIf: {
        label: 'Restart the cache',
        node: 'cache',
        fault: 'restart',
        opts: { downMs: 2000 },
        watch: [
          { when: [{ probe: { of: 'failing' }, atLeast: 0.5 }] },
          {
            when: [
              { probe: { of: 'fault', node: 'cache', kind: 'restart' }, below: 1 },
              { probe: { of: 'cachedKeys', node: 'cache' }, atLeast: 20 },
              { probe: { of: 'failing' }, below: 0.02 },
            ],
          },
        ],
        figs: [
          { probe: { of: 'failing' }, label: 'visits failing' },
          { probe: { of: 'cachedKeys', node: 'cache' }, label: 'items in the cache' },
          { probe: { of: 'arriving', node: 'db' }, label: 'reaching the database' },
        ],
        facts: {
          failPeak: { probe: { of: 'failing' }, as: 'pct', peak: true },
          keys: { probe: { of: 'cachedKeys', node: 'cache' }, as: 'count' },
        },
        say: 'At worst while it was down, {failPeak} of visits failed, since every visit goes through it. It came back empty and refilled to {keys} items.',
      },
    },
    {
      id: 'read-copies',
      name: 'Read copies',
      banner:
        'Traffic grew, so the database is the limit again. A read replica is a copy that answers reads. It can lag behind.',
      setup: withGrowth,
      predict: {
        ask: 'What do read copies cost?',
        choices: [
          'Nothing',
          'Reads can return old data',
          'Writes slow down for everyone',
        ],
        answer: 1,
      },
      act: {
        label: 'Add three read copies',
        change: { kind: 'build', build: withCopies },
      },
      watch: [
        {
          when: [
            { probe: { of: 'busy', node: 'db' }, below: 0.6 },
            { probe: { of: 'failing' }, below: 0.02 },
            { probe: { of: 'stale', node: 'db' }, atLeast: 0.01 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        { probe: { of: 'failing' }, label: 'visits failing' },
        {
          probe: { of: 'stale', node: 'db' },
          label: 'reads from a copy that was behind',
        },
      ],
      facts: {
        copies: {
          probe: { of: 'setting', node: 'db', field: 'replicaCount' },
          as: 'count',
        },
        dbArr: { probe: { of: 'arriving', node: 'db' }, as: 'rate' },
        dbBusy: { probe: { of: 'busy', node: 'db' }, as: 'pct' },
        lag: {
          probe: { of: 'setting', node: 'db', field: 'replicationLagMs' },
          as: 'ms',
        },
        stale: { probe: { of: 'stale', node: 'db' }, as: 'pct' },
      },
      why: '{copies} copies shared the {dbArr} requests a second, so the database side is {dbBusy} busy. The price: with {lag} of lag, {stale} of reads were behind.',
      interviewers: {
        ask: 'What happens when the primary fails?',
        hint: 'A copy may hold older data, so promoting it can lose writes. More copies also means more lag to manage.',
      },
      whatIf: {
        label: 'Let the copies fall behind',
        node: 'db',
        patch: { replicationLagMs: 2000 },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'db', field: 'replicationLagMs' },
                atLeast: 2000,
              },
              { probe: { of: 'stale', node: 'db' }, atLeast: 0.4 },
            ],
          },
        ],
        figs: [
          {
            probe: { of: 'stale', node: 'db' },
            label: 'reads from a copy that was behind',
          },
          { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        ],
        facts: {
          lag: {
            probe: { of: 'setting', node: 'db', field: 'replicationLagMs' },
            as: 'ms',
          },
          stale: { probe: { of: 'stale', node: 'db' }, as: 'pct' },
        },
        say: 'With {lag} of lag, {stale} of reads came from a copy that was behind.',
      },
    },
    {
      id: 'queue',
      name: 'A queue',
      banner:
        'Slow jobs, like resizing photos, wait in a queue. The visitor gets an answer at once and workers do the job.',
      setup: (t) => withUploads(withSiteQuiet(t)),
      predict: {
        ask: 'A burst of uploads arrives with no queue. What happens?',
        choices: ['All finish a bit late', 'Most fail in the burst', 'Nothing changes'],
        answer: 1,
      },
      act: {
        label: 'Add a queue and workers',
        change: { kind: 'build', build: withQueue },
      },
      watch: [
        { when: [{ probe: { of: 'arriving', node: 'uploads' }, atLeast: 40 }] },
        {
          when: [
            { probe: { of: 'arriving', node: 'uploads' }, below: 10 },
            { probe: { of: 'waiting', node: 'line' }, below: 1 },
          ],
        },
      ],
      figs: [
        { probe: { of: 'arriving', node: 'uploads' }, label: 'uploads arriving' },
        { probe: { of: 'waiting', node: 'line' }, label: 'jobs waiting in the line' },
        { probe: { of: 'busy', node: 'workers' }, label: 'workers busy' },
        { probe: { of: 'failing' }, label: 'uploads failing' },
      ],
      facts: {
        failPeak: { probe: { of: 'failing' }, as: 'pct', peak: true },
        waitPeak: { probe: { of: 'waiting', node: 'line' }, as: 'count', peak: true },
        workerBusy: { probe: { of: 'busy', node: 'workers' }, as: 'pct', peak: true },
      },
      why: 'With no queue, a burst failed most uploads. With one, {failPeak} failed at worst, the line peaked at {waitPeak} jobs, and workers peaked at {workerBusy} busy.',
      interviewers: {
        ask: 'What if a job arrives twice, or the queue fills?',
        hint: 'Cap the queue and answer "try later" when it is full. Clients retry with growing waits.',
      },
      whatIf: {
        label: 'Stop the workers for a while',
        node: 'workers',
        fault: 'pause',
        opts: { pauseMs: 6000 },
        watch: [
          {
            when: [
              { probe: { of: 'fault', node: 'workers', kind: 'pause' }, atLeast: 1 },
              { probe: { of: 'waiting', node: 'line' }, atLeast: 30 },
            ],
          },
          {
            when: [
              { probe: { of: 'fault', node: 'workers', kind: 'pause' }, below: 1 },
            ],
          },
        ],
        figs: [
          { probe: { of: 'waiting', node: 'line' }, label: 'jobs waiting in the line' },
          { probe: { of: 'served', node: 'workers' }, label: 'jobs finished a second' },
          { probe: { of: 'failing' }, label: 'uploads failing' },
        ],
        facts: {
          waitPeak: { probe: { of: 'waiting', node: 'line' }, as: 'count', peak: true },
          failPeak: { probe: { of: 'failing' }, as: 'pct', peak: true },
        },
        say: 'At the peak the line held {waitPeak} jobs and {failPeak} of uploads failed. Visitors got answers, but the work piled up.',
      },
    },
    {
      id: 'shards',
      name: 'Shards',
      banner:
        'A shard is one slice of the data on its own machine, picked by a key like user ID. Writes need shards.',
      setup: (t) => withWrites(withUploadsQuiet(t)),
      predict: {
        ask: 'Four shards instead of one: how much more can it take?',
        choices: ['About the same', 'Several times more', 'Only a little more'],
        answer: 1,
      },
      act: {
        label: 'Split into four shards',
        change: { kind: 'config', node: 'store', patch: { shardCount: 4 } },
      },
      watch: [
        {
          when: [
            { probe: { of: 'failing' }, below: 0.05 },
            {
              probe: { of: 'setting', node: 'store', field: 'shardCount' },
              atLeast: 4,
            },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'failing' }, label: 'writes failing' },
        {
          probe: { of: 'shardAverage', node: 'store' },
          label: 'shards busy on average',
        },
        { probe: { of: 'served', node: 'store' }, label: 'writes finished a second' },
      ],
      facts: {
        after: { probe: { of: 'served', node: 'store' }, as: 'rate' },
        before: { probe: { of: 'served', node: 'store' }, as: 'rate', before: true },
        failing: { probe: { of: 'failing' }, as: 'pct' },
        avgBusy: { probe: { of: 'shardAverage', node: 'store' }, as: 'pct' },
      },
      why: 'One store finished {before} writes a second at most. Four shards finished {after}, with {failing} failing and an average of {avgBusy} busy.',
      interviewers: {
        ask: 'How do you pick the shard key?',
        hint: 'A bad key makes a hot spot, where one shard takes most traffic. Joins and moving data get harder, so shard last.',
      },
      whatIf: {
        label: 'One account sends half the writes',
        node: 'store',
        patch: { hotKeyFraction: 0.5 },
        watch: [
          {
            when: [
              { probe: { of: 'busy', node: 'store' }, atLeast: 0.9 },
              { probe: { of: 'failing' }, atLeast: 0.2 },
            ],
            holdMs: 2000,
          },
        ],
        figs: [
          { probe: { of: 'busy', node: 'store' }, label: 'busiest shard' },
          {
            probe: { of: 'shardAverage', node: 'store' },
            label: 'shards busy on average',
          },
          { probe: { of: 'failing' }, label: 'writes failing' },
        ],
        facts: {
          maxBusy: { probe: { of: 'busy', node: 'store' }, as: 'pct' },
          avgBusy: { probe: { of: 'shardAverage', node: 'store' }, as: 'pct' },
          failing: { probe: { of: 'failing' }, as: 'pct' },
        },
        say: 'One shard ran {maxBusy} busy while the average was {avgBusy}, and {failing} of writes failed. More shards do not help, since one key lives on one shard.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Everything runs at once: balancer, web servers, cache, read copies, queue and shards. Give it a few seconds to settle.',
      setup: withEverything,
      watch: [
        {
          when: [
            { probe: { of: 'hits', node: 'cache' }, atLeast: 0.7 },
            { probe: { of: 'busy', node: 'db' }, below: 0.6 },
            { probe: { of: 'failing' }, below: 0.02 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'hits', node: 'cache' }, label: 'answered by the cache' },
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        {
          probe: { of: 'shardAverage', node: 'store' },
          label: 'shards busy on average',
        },
        { probe: { of: 'failing' }, label: 'requests failing' },
      ],
      facts: {
        hit: { probe: { of: 'hits', node: 'cache' }, as: 'pct' },
        dbBusy: { probe: { of: 'busy', node: 'db' }, as: 'pct' },
        avgBusy: { probe: { of: 'shardAverage', node: 'store' }, as: 'pct' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
      },
      why: 'Final numbers: the cache answers {hit} of reads and the database side is {dbBusy} busy. Shards average {avgBusy}. {goodputRps} requests a second are answered, {failing} fail.',
      wrapUp: {
        cannotShow: [
          {
            say: 'Sessions and sticky routing. Every service in the engine is already stateless, so we can only describe the idea, not show a stateful server breaking.',
            ref: BYTEBYTEGO,
          },
          {
            say: 'Load balancer health checks. The sources say a balancer skips servers that fail. In this simulator the balancer does not check health, so a crashed server behind it keeps drawing its share of visits. Losing a machine inside a service is modelled, but not health-check ejection.',
            ref: { text: 'System Design Primer', href: PRIMER.href },
          },
          {
            say: 'CDN geography. The CDN kind is an edge cache with a hit rate, so it cuts the origin load like the cache in step three, but there is no distance or latency map. You can drop one in and compare.',
            ref: BYTEBYTEGO,
          },
          {
            say: 'Several data centers. The region kind shows a failover window when a region dies, not DNS routing or keeping data in step across regions, which ByteByteGo names as the hard parts.',
            ref: BYTEBYTEGO,
          },
          {
            say: 'Logging, metrics and automation. The simulator is itself a metrics view, but it has no logs, no host-level dashboards and no deployment pipeline.',
            ref: BYTEBYTEGO,
          },
          {
            say: 'Relational against NoSQL, resharding and joins across shards, push against pull CDNs, and cache stampedes are not modelled. Hello Interview covers stampedes and hot keys.',
            ref: HELLO_CACHING,
          },
          {
            say: 'Real prices and hardware limits. The sources say a bigger machine costs more and has a ceiling, but the engine lets you type any capacity.',
            ref: { text: 'System Design Primer', href: PRIMER_AWS.href },
          },
        ],
        reading: [
          {
            ref: BYTEBYTEGO,
            note: 'The full ladder this lesson follows, including data centers, logging and sharding.',
          },
          {
            ref: PRIMER_AWS,
            note: 'The same ladder as numbered stages, with the 10 million user estimates. Uses AWS product names.',
          },
          {
            ref: PRIMER,
            note: 'Reference sections on load balancers, replication, caches, CDNs, queues and sharding, with the drawbacks of each.',
          },
          {
            ref: HELLO_CACHING,
            note: 'Cache-aside, expiry, eviction, stampedes and hot keys.',
          },
          {
            ref: HELLO_PREPARE,
            note: 'Honest framing for newcomers.',
          },
        ],
      },
    },
  ],
};
