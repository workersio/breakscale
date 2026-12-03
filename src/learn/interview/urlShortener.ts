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
    headline: 'About 100 million new links a day',
    does: [
      'Turn a long web address into a short link.',
      'Send anyone who opens it to the long address.',
      'Stay fast and up when clicks surge.',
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
        say: '100 million new links a day, about 1,160 a second, and 10 clicks per link, about 11,600 clicks a second.',
        ref: { text: 'ByteByteGo', href: BYTEBYTEGO.href },
      },
      {
        by: 'Hello Interview assumes',
        say: '100 million daily users, 5 clicks each: about 5,787 clicks a second. New links: about 100,000 a day.',
        ref: { text: 'Hello Interview', href: HELLO_BITLY.href },
      },
    ],
    method:
      "Divide a day's count by 86,400 (seconds in a day). Clicks far outnumber new links, so design for clicks.",
    framing: {
      say: 'This path teaches how busy systems behave. Interviews are a bonus: entry-level roles usually skip system design, says Hello Interview.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'one-server',
      name: 'One server',
      banner:
        'A click asks an API server (the program that answers) where a link goes. It asks a database, the store of links.',
      predict: {
        ask: '1,000 clicks a second arrive. What gives out first?',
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
        ask: 'What read to write ratio do you assume, and why?',
        hint: 'Sources assume anything from 10 reads per new link to 1,000. Pick one and say why.',
      },
    },
    {
      id: 'more-servers',
      name: 'More servers',
      banner:
        'Servers keep nothing between clicks, so we can add more. A load balancer (it shares clicks out between them) sits in front.',
      predict: {
        ask: 'We add two more servers. Does that fix it?',
        choices: [
          'Yes, it is fixed',
          'No, the database is still stuck',
          'It gets worse',
        ],
        answer: 1,
      },
      act: {
        label: 'Add a balancer and two servers',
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
      why: 'The servers keep up, but {dbArr} clicks a second reach the database, which finishes only {dbDone}. More servers mean more work for it, not more capacity.',
      interviewers: {
        ask: 'Why copy servers freely, but not the database?',
        hint: 'A server keeps nothing between clicks, so any copy can answer. A database holds data, so copies must stay in step.',
      },
    },
    {
      id: 'cache',
      name: 'A cache',
      banner:
        'A few links get most clicks. A cache, fast memory for popular answers, lets most clicks skip the database.',
      predict: {
        ask: 'With a cache, how many clicks can it answer?',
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
        ask: 'What happens when the cache is full, or a link expires?',
        hint: 'Hello Interview drops the least recently used link when full, and never caches a link longer than it lives.',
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
          { probe: { of: 'failing' }, label: 'clicks failing' },
          { probe: { of: 'cachedKeys', node: 'cache' }, label: 'links in the cache' },
          { probe: { of: 'arriving', node: 'db' }, label: 'reaching the database' },
        ],
        facts: {
          failPeak: { probe: { of: 'failing' }, as: 'pct', peak: true },
          keys: { probe: { of: 'cachedKeys', node: 'cache' }, as: 'count' },
        },
        say: 'Every click goes through the cache, so at worst {failPeak} of clicks failed while it was down. It came back empty and refilled to {keys} links.',
      },
    },
    {
      id: 'replicas',
      name: 'Read copies',
      banner:
        'Traffic grew, so the database is the limit again. A read replica, a copy that only answers reads, shares the misses.',
      setup: withGrowth,
      predict: {
        ask: 'What do read copies cost?',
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
          holdMs: 1500,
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
      why: 'The {copies} copies shared the {dbArr} requests a second the cache missed, so the database is {dbBusy} busy. The price: with {lag} lag, {stale} of reads came from a copy that was behind.',
      interviewers: {
        ask: 'Where is the single point of failure now?',
        hint: 'The Primer sends writes to a master with a standby. Think what happens to new links if the primary dies.',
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
        say: 'With {lag} of lag, {stale} of reads came from a copy that was behind. So a new link may not work for a moment.',
      },
    },
    {
      id: 'viral',
      name: 'A viral link',
      ring: 'api',
      banner:
        'Real traffic jumps: one link gets shared and nearly every click wants it. Watch where the burst lands.',
      predict: {
        ask: 'A link goes viral. What gives out first?',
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
      why: 'At the peak, {peakLoad} clicks a second came and the cache answered {hit}. Busiest, the database was {dbPeak} busy, the cache {cachePeak}, the API server {apiPeak}, so {failPeak} of clicks failed.',
      interviewers: {
        ask: 'What breaks first at 10 times the traffic?',
        hint: 'Hello Interview splits reading and writing into separate services, so each grows on its own.',
      },
    },
    {
      id: 'rate-limit',
      name: 'Limit creates',
      banner:
        'A script could create links without end. A rate limiter lets a steady number through and turns the rest away at once.',
      predict: {
        ask: 'A flood of creates arrives. What happens to the extras?',
        choices: [
          'Queues them for later',
          'Turns them away at once',
          'Slows everything down',
        ],
        answer: 1,
      },
      setup: endSpike,
      act: {
        label: 'Add creators behind a limiter',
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
        ask: 'Limit per IP, per user or per API key, and where?',
        hint: 'ByteByteGo limits by IP or other rules. Stripe limits each user. Pick one and say why.',
      },
      whatIf: {
        label: 'Remove the limit',
        node: 'limiter',
        ring: 'links',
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
        say: 'With no limit, {admitted} creates a second hit the write path. It was {linksBusy} busy and finished only {linksDone} a second, so the rest waited or failed.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Clicks pass a load balancer and a cache, misses spread over read copies, and new links pass a limiter. Let it settle.',
      watch: [
        {
          when: [
            { probe: { of: 'hits', node: 'cache' }, atLeast: 0.7 },
            { probe: { of: 'busy', node: 'db' }, below: 0.6 },
            { probe: { of: 'busy', node: 'links' }, below: 0.5 },
          ],
          holdMs: 1500,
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
      why: 'Final numbers: the cache answers {hit} of clicks and the database side is {dbBusy} busy. The limiter turns away {refused} creates a second, and the write path is {linksBusy} busy.',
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
