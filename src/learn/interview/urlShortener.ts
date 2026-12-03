import type { Question, Ref } from './types';
import {
  startDesign,
  withCache,
  withCreates,
  withGrowth,
  withMoreServers,
  withReplicas,
  endSpike,
  VIRAL_CONFIG,
} from './urlShortener.designs';

/* ------------------------------------------------------------------ *
 * "Design a URL shortener", the question and six steps.
 *
 * Every claim below is checked against the engine in lessons.test.ts, at
 * several seeds. Copy never states a result: each `{name}` hole is a
 * reading taken when the step ticks.
 * ------------------------------------------------------------------ */

const HELLO_BITLY: Ref = {
  text: 'Hello Interview: Bitly breakdown',
  href: 'https://www.hellointerview.com/learn/system-design/problem-breakdowns/bitly',
};
const BYTEBYTEGO: Ref = {
  text: 'ByteByteGo: Design a URL Shortener',
  href: 'https://bytebytego.com/courses/system-design-interview/design-a-url-shortener',
};
const PRIMER_PASTEBIN: Ref = {
  text: 'System Design Primer: Pastebin',
  href: 'https://github.com/donnemartin/system-design-primer/blob/master/solutions/system_design/pastebin/README.md',
};
const DESIGNGURUS: Ref = {
  text: 'DesignGurus: URL shortening',
  href: 'https://www.designgurus.io/blog/url-shortening',
};
const STRIPE: Ref = {
  text: 'Stripe: Scaling your API with rate limiters',
  href: 'https://stripe.com/blog/rate-limiters',
};
const HELLO_PREPARE: Ref = {
  text: 'Hello Interview: how to prepare',
  href: 'https://www.hellointerview.com/learn/system-design/in-a-hurry/introduction',
};

export const URL_SHORTENER: Question = {
  id: 'url-shortener',
  name: 'Design a URL shortener',
  blurb: 'Build it one piece at a time, and watch what each piece fixes.',
  intro: {
    title: 'The question',
    does: [
      'Turn a long web address into a short link.',
      'Send anyone who opens a short link to the long address.',
    ],
    how: {
      by: { text: 'Hello Interview', href: HELLO_BITLY.href },
      lines: [
        'A click gets its answer in under 100 ms (a tenth of a second).',
        'The service is up 99.99% of the time.',
        'Staying up matters more than every copy of the data agreeing at once. Hello Interview writes this as "availability > consistency". It is fine if a brand new link takes a moment to work everywhere, as long as the service stays up.',
        'Each short code must point to exactly one long address. Hello Interview lists that as its own requirement.',
      ],
    },
    quoted: [
      {
        by: 'ByteByteGo assumes',
        say: '100 million new links a day, which is about 1,160 new links a second, and 10 clicks for every new link, which is about 11,600 clicks a second.',
        ref: { text: 'ByteByteGo', href: BYTEBYTEGO.href },
      },
      {
        by: 'Hello Interview assumes',
        say: '100 million daily users with 5 clicks each, which is 500 million clicks a day, or about 5,787 clicks a second. It puts new links at about 100,000 a day, roughly 1 a second.',
        ref: { text: 'Hello Interview', href: HELLO_BITLY.href },
      },
    ],
    method:
      'To get a rate, divide what happens in a day by 86,400, the seconds in a day. Clicks far outnumber new links in every source, so we design for clicks first.',
    framing: {
      say: 'This path teaches how systems behave when they get busy. Interview practice is a bonus: Hello Interview says entry-level roles usually do not include a system design interview.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'one-server',
      name: 'One server',
      banner:
        'A URL shortener turns a long web address into a short link. Each click asks our API server (the program that answers it) where the link points, and the server looks it up in a database (the store that holds every link).',
      predict: {
        ask: 'We are about to send 1,000 clicks a second. Which part gives out first?',
        choices: ['The API server', 'The database', 'Neither, it copes fine'],
        answer: 1,
      },
      act: {
        label: 'Send 1,000 clicks a second',
        change: { kind: 'config', node: 'client', patch: { rps: 1000 } },
      },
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
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        { probe: { of: 'failing' }, label: 'clicks failing' },
        { probe: { of: 'goodput' }, label: 'answered a second' },
      ],
      facts: {
        first: { first: true },
        dbBusy: { probe: { of: 'busy', node: 'db' }, as: 'pct' },
        dbDone: { probe: { of: 'served', node: 'db' }, as: 'rate' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'The {first} fills up first. It is {dbBusy} busy and can only finish {dbDone} clicks a second, so {failing} of clicks fail.',
      interviewers: {
        ask: 'What is your read to write ratio, and how did you get it?',
        hint: 'The sources assume anything from 10 reads per new link up to 1,000. Say which you assume and why.',
      },
    },
    {
      id: 'more-servers',
      name: 'More servers',
      banner:
        'API servers do not remember anything between clicks, so we can add more of them. A load balancer (a program that shares the clicks out between them) sits in front.',
      predict: {
        ask: 'We add two more API servers. Does that fix the problem?',
        choices: [
          'Yes, it is fixed',
          'No, the database is still stuck',
          'It gets worse',
        ],
        answer: 1,
      },
      act: {
        label: 'Add a load balancer and two servers',
        change: { kind: 'build', build: withMoreServers },
      },
      watch: [
        {
          when: [
            { probe: { of: 'busy', node: 'db' }, atLeast: 0.9 },
            { probe: { of: 'arriving', node: 'db' }, atLeast: 700 },
            { probe: { of: 'failing' }, atLeast: 0.2 },
          ],
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        { probe: { of: 'arriving', node: 'db' }, label: 'reaching the database' },
        { probe: { of: 'failing' }, label: 'clicks failing' },
      ],
      facts: {
        dbArr: { probe: { of: 'arriving', node: 'db' }, as: 'rate' },
        dbDone: { probe: { of: 'served', node: 'db' }, as: 'rate' },
      },
      why: 'The servers keep up now, but {dbArr} clicks a second reach the database and it still finishes only {dbDone}. More servers send it more work, not more capacity.',
      interviewers: {
        ask: 'Why can you add API servers freely, but not copies of the database?',
        hint: 'A server that keeps nothing between clicks can be copied: any copy answers any click. A database holds the data, so copies must be kept in step.',
      },
    },
    {
      id: 'cache',
      name: 'A cache',
      banner:
        'We assume a few short links are far more popular than the rest. A cache keeps their answers in fast memory, so most clicks never reach the database.',
      predict: {
        ask: 'With a cache in front of the database, how many clicks can it answer on its own?',
        choices: ['Almost none', 'About half', 'Most of them'],
        answer: 2,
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
        { probe: { of: 'failing' }, label: 'clicks failing' },
      ],
      facts: {
        hit: { probe: { of: 'hits', node: 'cache' }, as: 'pct' },
        dbArr: { probe: { of: 'arriving', node: 'db' }, as: 'rate' },
        cacheArr: { probe: { of: 'arriving', node: 'cache' }, as: 'rate' },
      },
      why: 'The cache answers {hit} of clicks, so the database only sees {dbArr} a second instead of {cacheArr}.',
      interviewers: {
        ask: 'What do you do when the cache is full, and when a link is deleted or expires?',
        hint: 'Hello Interview drops the least recently used link when the cache is full, and keeps a cached link no longer than the link itself lives.',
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
          { probe: { of: 'failing' }, label: 'clicks failing' },
          { probe: { of: 'cachedKeys', node: 'cache' }, label: 'links in the cache' },
          { probe: { of: 'arriving', node: 'db' }, label: 'reaching the database' },
        ],
        facts: {
          failPeak: { probe: { of: 'failing' }, as: 'pct', peak: true },
          keys: { probe: { of: 'cachedKeys', node: 'cache' }, as: 'count' },
        },
        say: 'In this design every click goes through the cache, so while it was down up to {failPeak} of clicks failed. It came back empty and has refilled to {keys} links. A common design lets clicks fall back to the database, which then takes the rush.',
      },
    },
    {
      id: 'replicas',
      name: 'Read copies',
      banner:
        'Traffic has grown, so more clicks miss the cache and the database is the limit again. A read replica is a copy of the database that only answers reads, so several copies can share the misses. The original, which still takes every new link, is called the primary. The cost: a copy can be a moment behind the primary.',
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
        change: { kind: 'build', build: withReplicas },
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
        { probe: { of: 'failing' }, label: 'clicks failing' },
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
        failing: { probe: { of: 'failing' }, as: 'pct' },
        lag: {
          probe: { of: 'setting', node: 'db', field: 'replicationLagMs' },
          as: 'ms',
        },
        stale: { probe: { of: 'stale', node: 'db' }, as: 'pct' },
      },
      why: 'The {copies} copies shared the {dbArr} requests a second the cache missed, so the database side is {dbBusy} busy and {failing} of clicks fail. The price: with {lag} of lag, {stale} of reads came from a copy that was behind.',
      interviewers: {
        ask: 'Where is the single point of failure now?',
        hint: 'The System Design Primer sends cache misses to read replicas and writes to a master that has a standby. Think about what happens to new links if the primary goes down.',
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
          { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        ],
        facts: {
          lag: {
            probe: { of: 'setting', node: 'db', field: 'replicationLagMs' },
            as: 'ms',
          },
          stale: { probe: { of: 'stale', node: 'db' }, as: 'pct' },
        },
        say: 'With {lag} of lag, {stale} of reads came from a copy that was behind. For a shortener, that shows up as a brand new link not working for a moment.',
      },
    },
    {
      id: 'viral',
      name: 'A viral link',
      banner:
        'Until now traffic was steady. Real traffic jumps: one link gets shared, nearly every click is for it, and the clicks arrive in short bursts far above normal. We will make that happen and see where the extra clicks land. The burst is short, so the numbers below are taken at its peak.',
      predict: {
        ask: 'A link goes viral. Which part gives out first?',
        choices: ['The cache', 'The database', 'The API servers'],
        answer: 2,
      },
      act: {
        label: 'Make one link go viral',
        change: { kind: 'config', node: 'client', patch: VIRAL_CONFIG },
      },
      watch: [
        { when: [{ probe: { of: 'arriving', node: 'client' }, atLeast: 5000 }] },
        { when: [{ probe: { of: 'arriving', node: 'client' }, below: 1000 }] },
      ],
      figs: [
        { probe: { of: 'arriving', node: 'client' }, label: 'clicks arriving' },
        { probe: { of: 'hits', node: 'cache' }, label: 'answered by the cache' },
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        { probe: { of: 'failing' }, label: 'clicks failing' },
      ],
      facts: {
        peakLoad: { probe: { of: 'arriving', node: 'client' }, as: 'rate', peak: true },
        hit: { probe: { of: 'hits', node: 'cache' }, as: 'pct' },
        cachePeak: { probe: { of: 'busy', node: 'cache' }, as: 'pct', peak: true },
        dbPeak: { probe: { of: 'busy', node: 'db' }, as: 'pct', peak: true },
        apiPeak: { probe: { of: 'busy', node: 'api' }, as: 'pct', peak: true },
        failPeak: { probe: { of: 'failing' }, as: 'pct', peak: true },
      },
      why: 'At the peak, {peakLoad} clicks a second arrived, and the cache answered {hit} of them. At their busiest the database side was {dbPeak} busy, the cache {cachePeak} and the first API server {apiPeak}. The cache absorbing the hot link is why the load moved to the API servers. At the worst moment {failPeak} of clicks failed.',
      interviewers: {
        ask: 'What breaks first at 10 times the traffic, and how would you scale just that?',
        hint: 'Hello Interview splits reading (opening a link) and writing (creating one) into separate services, so each can grow on its own.',
      },
    },
    {
      id: 'rate-limit',
      name: 'Limit creates',
      banner:
        "Anyone can ask to create a short link, and a script could ask without end. A rate limiter (called the limiter below) lets through a steady number of requests a second and turns the rest away at once. The viral burst is over. Here a second group of visitors creates links, on a write path (the part of the system that saves new links) of its own so we can watch it. The top bar's Failing figure counts the creates the limiter turns away.",
      predict: {
        ask: 'A flood of create requests arrives. What does the limiter do with the extras?',
        choices: [
          'Queues them for later',
          'Turns them away at once',
          'Slows everything down',
        ],
        answer: 1,
      },
      setup: endSpike,
      act: {
        label: 'Add link creators behind a rate limiter',
        change: { kind: 'build', build: withCreates },
      },
      watch: [
        {
          when: [
            { probe: { of: 'refused', node: 'limiter' }, atLeast: 100 },
            { probe: { of: 'busy', node: 'links' }, below: 0.5 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'arriving', node: 'limiter' }, label: 'creates asked for' },
        { probe: { of: 'admitted', node: 'limiter' }, label: 'let through' },
        { probe: { of: 'refused', node: 'limiter' }, label: 'turned away' },
        { probe: { of: 'busy', node: 'links' }, label: 'write path busy' },
      ],
      facts: {
        asked: { probe: { of: 'arriving', node: 'limiter' }, as: 'rate' },
        admitted: { probe: { of: 'admitted', node: 'limiter' }, as: 'rate' },
        refused: { probe: { of: 'refused', node: 'limiter' }, as: 'rate' },
        linksBusy: { probe: { of: 'busy', node: 'links' }, as: 'pct' },
      },
      why: 'Creators asked for {asked} new links a second. The limiter let {admitted} through and turned away {refused}, so the write path stayed {linksBusy} busy.',
      interviewers: {
        ask: 'Do you limit per IP address, per user or per API key, and where does the limiter run?',
        hint: "ByteByteGo says to limit by IP address or other rules. Stripe's article limits each user. Pick one and say why.",
      },
      whatIf: {
        label: 'What if there is no limit?',
        node: 'limiter',
        patch: { rateLimitRps: 10_000, burst: 10_000 },
        watch: [
          {
            when: [{ probe: { of: 'busy', node: 'links' }, atLeast: 0.9 }],
            holdMs: 2000,
          },
        ],
        figs: [
          { probe: { of: 'admitted', node: 'limiter' }, label: 'let through' },
          { probe: { of: 'busy', node: 'links' }, label: 'write path busy' },
          { probe: { of: 'served', node: 'links' }, label: 'new links finished' },
        ],
        facts: {
          admitted: { probe: { of: 'admitted', node: 'limiter' }, as: 'rate' },
          linksBusy: { probe: { of: 'busy', node: 'links' }, as: 'pct' },
          linksDone: { probe: { of: 'served', node: 'links' }, as: 'rate' },
        },
        say: 'With no limit, {admitted} creates a second reached the write path. The write path was {linksBusy} busy and could finish only {linksDone} a second, so the rest waited or failed.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Clicks go through a load balancer and a cache, the misses spread over read copies, and new links pass a rate limiter first. Give it a few seconds to settle.',
      watch: [
        {
          when: [
            { probe: { of: 'hits', node: 'cache' }, atLeast: 0.7 },
            { probe: { of: 'busy', node: 'db' }, below: 0.6 },
            { probe: { of: 'busy', node: 'links' }, below: 0.5 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'hits', node: 'cache' }, label: 'answered by the cache' },
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        { probe: { of: 'refused', node: 'limiter' }, label: 'creates turned away' },
        { probe: { of: 'busy', node: 'links' }, label: 'write path busy' },
      ],
      facts: {
        hit: { probe: { of: 'hits', node: 'cache' }, as: 'pct' },
        dbBusy: { probe: { of: 'busy', node: 'db' }, as: 'pct' },
        refused: { probe: { of: 'refused', node: 'limiter' }, as: 'rate' },
        linksBusy: { probe: { of: 'busy', node: 'links' }, as: 'pct' },
      },
      why: 'Final numbers: the cache answers {hit} of clicks and the database side is {dbBusy} busy. The rate limiter turns away {refused} creates a second, and the write path is {linksBusy} busy.',
      wrapUp: {
        cannotShow: [
          {
            say: 'How the short code is made is not modelled. Hello Interview covers two ways: hash the address (scramble it into a fixed-length code), or count and turn the count into letters and digits.',
            ref: HELLO_BITLY,
          },
          {
            say: 'Why codes use base62, the 62 characters 0 to 9, a to z and A to Z that are safe in a web address, is arithmetic, not something the simulator runs.',
            ref: BYTEBYTEGO,
          },
          {
            say: 'A 301 redirect can be remembered by browsers, so fewer clicks reach you but you cannot count them; a 302 keeps every click passing through you. The simulator has no web status codes.',
            ref: BYTEBYTEGO,
          },
          {
            say: "Which kind of database to use (one with tables, or a simpler key and value store) is not shown, because the simulator's database has no tables.",
            ref: HELLO_BITLY,
          },
          {
            say: 'Counting clicks is left out. The Primer counts hits by running batch jobs (programs that run over saved logs later) over server logs; Hello Interview treats real-time analytics as out of scope.',
            ref: PRIMER_PASTEBIN,
          },
          {
            say: 'Bloom filters (a compact check that says "definitely not seen" or "maybe seen") and filtering bad links are not modelled.',
            ref: BYTEBYTEGO,
          },
        ],
        reading: [
          {
            ref: HELLO_BITLY,
            note: 'Free, and clear about the tradeoffs.',
          },
          {
            ref: BYTEBYTEGO,
            note: 'The full chapter with the estimates, base62, 301 versus 302 and the bloom filter.',
          },
          {
            ref: PRIMER_PASTEBIN,
            note: 'A Pastebin design, not a shortener, but good for the estimate method and read replicas.',
          },
          {
            ref: DESIGNGURUS,
            note: 'A course blog. Read it for key generation and partitioning.',
          },
          {
            ref: STRIPE,
            note: 'General rate limiting from a production API; it does not mention shorteners.',
          },
        ],
      },
    },
  ],
};
