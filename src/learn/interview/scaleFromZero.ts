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
      'Run a site that starts with one visitor and keeps working as more arrive.',
      'Find what gives out first, fix that, and look again.',
    ],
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
        say: '10 million users, 1 billion writes and 100 billion reads a month, which is 100 reads for every write, with 1 KB per write. Its own arithmetic: about 400 writes a second and 40,000 reads a second on average, and about 1 TB of new content a month.',
        ref: { text: 'System Design Primer', href: PRIMER_AWS.href },
      },
      {
        by: 'ByteByteGo assumes',
        say: 'a visitor 30 ms from a nearby edge server against 120 ms from the origin, as an example of why a CDN (a network of caches near visitors) helps. It is a teaching example, not a measurement.',
        ref: { text: 'ByteByteGo', href: BYTEBYTEGO.href },
      },
      {
        by: 'Hello Interview assumes',
        say: 'about 50 ms for a database read and about 1 ms for an in-memory cache read, as a rough illustration.',
        ref: { text: 'Hello Interview: Caching', href: HELLO_CACHING.href },
      },
    ],
    method:
      'To get a rate, divide a month or a day of traffic by the seconds in it. Reads far outnumber writes in every source here, so design for reads first.',
    framing: {
      say: 'This path teaches how systems behave when they get busy. Interview practice is a bonus: Hello Interview says entry-level roles usually do not include a system design interview.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'web-and-db',
      name: 'Web and database',
      banner:
        'A tiny site can run everything on one machine. We start already split in two: a web server (the program that answers visitors) and a database (the store that keeps their data). Split, you can grow one without the other. Send many more visitors and see which fills up first.',
      predict: {
        ask: 'We are about to send 600 visitors a second. Which part gives out first?',
        choices: ['The web server', 'The database', 'Neither, it copes fine'],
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
        { probe: { of: 'busy', node: 'web' }, label: 'web server full' },
        { probe: { of: 'busy', node: 'db' }, label: 'database full' },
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
      why: 'The {first} filled up first. It was {webBusy} full while the database was only {dbBusy} full, and {failing} of visits failed. Only {goodputRps} of {offeredRps} visits a second were answered.',
      interviewers: {
        ask: 'Scale up or scale out, and why?',
        hint: 'ByteByteGo and the Primer both say a bigger machine is simple but has a ceiling, costs a lot and leaves one machine that can fail. Adding more machines is what large systems end up doing.',
      },
      whatIf: {
        label: 'What if we just buy a bigger web server?',
        node: 'web',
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
          { probe: { of: 'busy', node: 'web' }, label: 'web server full' },
          { probe: { of: 'busy', node: 'db' }, label: 'database full' },
          { probe: { of: 'failing' }, label: 'visits failing' },
        ],
        facts: {
          dbBusy: { probe: { of: 'busy', node: 'db' }, as: 'pct' },
          failing: { probe: { of: 'failing' }, as: 'pct' },
        },
        say: 'With a bigger web server the database became the limit: it was {dbBusy} full and {failing} of visits still failed. The sources call a bigger machine vertical scaling.',
      },
    },
    {
      id: 'many-web',
      name: 'Many web servers',
      banner:
        'A stateless server keeps nothing about you between requests, so any copy can answer any visitor. A load balancer (a program that shares visitors out between copies) sits in front. Add three copies and see what is limiting now.',
      predict: {
        ask: 'With three web servers, does the site keep up?',
        choices: [
          'Yes, it is fixed',
          'No, the database is now the limit',
          'It gets worse',
        ],
        answer: 1,
      },
      act: {
        label: 'Add a load balancer and three web servers',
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
        { probe: { of: 'busy', node: 'db' }, label: 'database full' },
        { probe: { of: 'arriving', node: 'db' }, label: 'reaching the database' },
        { probe: { of: 'failing' }, label: 'visits failing' },
      ],
      facts: {
        dbArr: { probe: { of: 'arriving', node: 'db' }, as: 'rate' },
        dbDone: { probe: { of: 'served', node: 'db' }, as: 'rate' },
        dbBusy: { probe: { of: 'busy', node: 'db' }, as: 'pct' },
      },
      why: 'With three web servers, {dbArr} requests a second reached the database and it finished only {dbDone}. It was {dbBusy} full. More web servers sent it more work, not more capacity.',
      interviewers: {
        ask: 'What does stateless mean, and where do sessions go?',
        hint: 'ByteByteGo moves session data out of the servers into a shared store, such as a database or Redis, so any copy can serve any visitor. Servers that keep sessions need sticky sessions, which make adding and removing servers harder. The simulator does not model sessions.',
      },
    },
    {
      id: 'cache',
      name: 'A cache',
      banner:
        'A cache is fast memory that keeps answers you already looked up. If most visitors ask for the same popular things, most requests are answered there and never reach the database.',
      predict: {
        ask: "If the cache answers most requests, what happens to the database's load?",
        choices: ['It stays the same', 'It falls a lot', 'It doubles'],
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
        { probe: { of: 'busy', node: 'db' }, label: 'database full' },
        { probe: { of: 'failing' }, label: 'visits failing' },
      ],
      facts: {
        hit: { probe: { of: 'hits', node: 'cache' }, as: 'pct' },
        dbArr: { probe: { of: 'arriving', node: 'db' }, as: 'rate' },
        cacheArr: { probe: { of: 'arriving', node: 'cache' }, as: 'rate' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'The cache answered {hit} of requests, so the database saw {dbArr} a second instead of {cacheArr}, and {failing} of visits failed.',
      interviewers: {
        ask: 'How long do you keep an answer, and what do you drop when the cache is full?',
        hint: "ByteByteGo's example expires entries after an hour and says a short expiry reloads the database too often while a long one serves stale data. Hello Interview describes dropping the least recently used entry.",
      },
      whatIf: {
        label: 'What if the cache restarts?',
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
        say: 'While it was down {failPeak} of visits failed, because every visit goes through it here. It came back empty and refilled to {keys} items.',
      },
    },
    {
      id: 'read-copies',
      name: 'Read copies',
      banner:
        'Traffic has grown, so even with the cache the database is the limit again. A read replica is a copy of the database that only answers reads. The original still takes every write. The cost: a copy can be a little behind.',
      setup: withGrowth,
      predict: {
        ask: 'What is the cost of read copies?',
        choices: [
          'They cost nothing',
          'A read may return old data',
          'Writes get slower for everyone',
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
        { probe: { of: 'busy', node: 'db' }, label: 'database full' },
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
      why: '{copies} copies shared the {dbArr} requests a second the cache missed, so the database side is {dbBusy} full. The price: with {lag} of lag, {stale} of reads came from a copy that was behind.',
      interviewers: {
        ask: 'What happens when the primary fails?',
        hint: 'ByteByteGo says promoting a copy is hard because it may hold older data. The Primer lists lost writes if the primary dies before copying, and growing lag as copies multiply.',
      },
      whatIf: {
        label: 'What if the copies fall further behind?',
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
          { probe: { of: 'busy', node: 'db' }, label: 'database full' },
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
        "Some jobs are slow, like resizing a photo. A queue is a line where jobs wait. The visitor gets an answer at once, and workers (programs that take jobs off the line) do the slow part. We pause the main site's visitors so the numbers are only about uploads. Watch what a burst of uploads does with and without the line.",
      setup: (t) => withUploads(withSiteQuiet(t)),
      predict: {
        ask: 'A burst of uploads arrives, each taking 0.4 seconds of work. With no queue, what happens?',
        choices: [
          'They all finish a bit late',
          'Most fail during the burst',
          'Nothing changes',
        ],
        answer: 1,
      },
      act: {
        label: 'Put a queue and workers in between',
        change: { kind: 'build', build: withQueue },
      },
      watch: [
        { when: [{ probe: { of: 'arriving', node: 'uploads' }, atLeast: 50 }] },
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
        { probe: { of: 'busy', node: 'workers' }, label: 'workers full' },
        { probe: { of: 'failing' }, label: 'uploads failing' },
      ],
      facts: {
        failPeak: { probe: { of: 'failing' }, as: 'pct', peak: true },
        waitPeak: { probe: { of: 'waiting', node: 'line' }, as: 'count', peak: true },
        workerBusy: { probe: { of: 'busy', node: 'workers' }, as: 'pct', peak: true },
      },
      why: 'Each burst failed most uploads when the resizer was asked directly, and with the queue {failPeak} failed at worst. The line peaked at {waitPeak} jobs and the workers were {workerBusy} full as they drained it.',
      interviewers: {
        ask: 'What if a job is delivered twice, or the queue fills?',
        hint: 'The Primer says to cap the queue and answer with an "unavailable, try later" response when it is full, and to have clients retry with growing waits. The engine can inject duplicate delivery, but this lesson does not use it.',
      },
      whatIf: {
        label: 'What if the workers stop for a while?',
        node: 'workers',
        fault: 'pause',
        opts: { pauseMs: 12000 },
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
        say: 'With the workers stopped the line grew to {waitPeak} jobs waiting, and at worst {failPeak} of uploads failed. The visitors still got an answer, but the work was not getting done.',
      },
    },
    {
      id: 'shards',
      name: 'Shards',
      banner:
        'A shard is one slice of the data, kept on its own machine. Which slice a request goes to depends on a key, like the user ID. Writes cannot use read copies, so here we split a busy write store four ways. Uploads pause so the numbers are only about writes.',
      setup: (t) => withWrites(withUploadsQuiet(t)),
      predict: {
        ask: 'Splitting one store into four shards: how much more can it take?',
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
      why: 'The one store finished at most {before} writes a second. Four shards finished {after} writes a second, and {failing} of writes failed. The shards averaged {avgBusy} full.',
      interviewers: {
        ask: 'How do you pick the shard key, and what is the hot spot problem?',
        hint: 'ByteByteGo describes user_id % 4, the "celebrity" problem where one key overloads a shard, and the pain of joins and moving data when you add shards. It treats sharding as the last step, after everything else.',
      },
      whatIf: {
        label: 'What if one account sends half of all writes?',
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
        say: 'One shard ran {maxBusy} full while the average was {avgBusy}, and {failing} of writes failed. Adding more shards does not help, because one key still lives on one shard.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Visitors go through a load balancer and web servers to a cache, the misses spread over read copies, uploads wait in a queue for workers, and writes are split over shards. All three paths run at once. Give it a few seconds to settle.',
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
        { probe: { of: 'busy', node: 'db' }, label: 'database full' },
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
      why: 'Final numbers: the cache answers {hit} of reads and the database side is {dbBusy} full. The shards average {avgBusy} full. {goodputRps} requests a second are answered and {failing} fail.',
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
