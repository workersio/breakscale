import type { Question } from './types';
import {
  startDesign,
  withCache,
  withClickQueue,
  withClicks,
  withMoreServers,
} from './urlShortener.designs';

/* ------------------------------------------------------------------ *
 * "Design a URL shortener", five steps.
 *
 * Every claim below is checked against the engine in lessons.test.ts, at
 * several seeds. Copy never states a result: each `{name}` hole is a
 * reading taken when the step ticks.
 * ------------------------------------------------------------------ */

export const URL_SHORTENER: Question = {
  id: 'url-shortener',
  name: 'Design a URL shortener',
  blurb: 'Build it one piece at a time, and watch what each piece fixes.',
  start: startDesign,
  steps: [
    {
      id: 'one-server',
      name: 'One server',
      banner:
        'Each click on a short link asks our API server where it points. The server looks the answer up in a database. A hundred clicks a second is easy. What if a lot more people show up?',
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
      why: 'The {first} fills up first. It is {dbBusy} busy and can only finish {dbDone} requests a second, so {failing} of clicks fail.',
    },
    {
      id: 'more-servers',
      name: 'More servers',
      banner:
        'Our API servers do not remember anything between clicks, so any server can answer any click. That means we can add more of them. A load balancer shares the clicks out between them.',
      predict: {
        ask: 'We add two more API servers. How many clicks get answered each second?',
        choices: [
          'About three times as many',
          'About the same as before',
          'Fewer than before',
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
        { probe: { of: 'busy', node: 'api' }, label: 'API server busy' },
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        { probe: { of: 'goodput' }, label: 'answered a second' },
      ],
      facts: {
        apiBusy: { probe: { of: 'busy', node: 'api' }, as: 'pct' },
        dbArr: { probe: { of: 'arriving', node: 'db' }, as: 'rate' },
        dbDone: { probe: { of: 'served', node: 'db' }, as: 'rate' },
      },
      why: 'The API servers are only {apiBusy} busy now, but {dbArr} requests a second reach the database and it still finishes only {dbDone}. More servers send it more work, not more capacity.',
    },
    {
      id: 'cache',
      name: 'A cache',
      banner:
        'A few short links are far more popular than the rest. A cache keeps those answers in fast memory, so most clicks never reach the database. We make a few links much hotter than the others, like real traffic.',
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
      why: 'The cache answers {hit} of reads, so the database only sees {dbArr} a second instead of {cacheArr}.',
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
          dbPeak: { probe: { of: 'arriving', node: 'db' }, as: 'rate', peak: true },
        },
        say: 'While it was down, up to {failPeak} of clicks failed, because every click goes through the cache. It came back empty and has refilled to {keys} links. The database never saw more than {dbPeak} a second. One cache is a weak spot, so real systems run several.',
      },
    },
    {
      id: 'click-counts',
      name: 'Counting clicks',
      banner:
        'We also count every click, so we can show how popular a link is. Those counts arrive in sudden bursts, and right now they go straight into the database. A queue can hold a burst, and a worker can pass the counts on at a pace the database can take.',
      setup: withClicks,
      predict: {
        ask: 'A burst of clicks arrives while a queue sits in the way. What happens?',
        choices: [
          'The database stays calm and the burst waits in the queue',
          'The database takes the whole burst anyway',
          'The queue drops most of the clicks',
        ],
        answer: 0,
      },
      act: {
        label: 'Add a queue and a worker',
        change: { kind: 'build', build: withClickQueue },
      },
      watch: [
        {
          when: [
            { probe: { of: 'waiting', node: 'queue' }, atLeast: 100 },
            { probe: { of: 'failing' }, below: 0.02 },
          ],
          holdMs: 800,
        },
      ],
      figs: [
        {
          probe: { of: 'waiting', node: 'queue' },
          label: 'counts waiting in the queue',
        },
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        { probe: { of: 'failing' }, label: 'clicks failing' },
      ],
      facts: {
        waiting: { probe: { of: 'waiting', node: 'queue' }, as: 'count', peak: true },
        workerRate: { probe: { of: 'served', node: 'worker' }, as: 'rate' },
        dbBusy: { probe: { of: 'busy', node: 'db' }, as: 'pct' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'The burst waited in the queue, {waiting} counts at once, and the worker passed them on at {workerRate} a second. The database stayed {dbBusy} busy and {failing} of clicks failed.',
      whatIf: {
        label: 'What if the worker stops?',
        node: 'worker',
        fault: 'pause',
        opts: { pauseMs: 10_000 },
        watch: [
          {
            when: [
              { probe: { of: 'fault', node: 'worker', kind: 'pause' }, atLeast: 1 },
              { probe: { of: 'waiting', node: 'queue' }, atLeast: 450 },
            ],
          },
        ],
        figs: [
          {
            probe: { of: 'waiting', node: 'queue' },
            label: 'counts waiting in the queue',
          },
          { probe: { of: 'turnedAway', node: 'queue' }, label: 'counts dropped' },
          { probe: { of: 'failing' }, label: 'clicks failing' },
        ],
        facts: {
          waiting: { probe: { of: 'waiting', node: 'queue' }, as: 'count' },
          dropped: { probe: { of: 'turnedAway', node: 'queue' }, as: 'rate' },
          failing: { probe: { of: 'failing' }, as: 'pct' },
        },
        say: 'With the worker stopped, {waiting} counts are waiting in the queue and it is dropping {dropped} a second. Clicks still work, with {failing} failing. A queue is a buffer: nothing is lost while it has room.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Here is the whole design. Clicks go through a load balancer to several API servers, then a cache, and only the misses reach the database. Click counts wait in a queue. Give it a few seconds to settle, then read the numbers.',
      watch: [
        {
          when: [
            { probe: { of: 'failing' }, below: 0.02 },
            { probe: { of: 'goodput' }, atLeast: 800 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'goodput' }, label: 'answered a second' },
        { probe: { of: 'hits', node: 'cache' }, label: 'answered by the cache' },
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        { probe: { of: 'p99' }, label: 'slowest 1 in 100' },
      ],
      facts: {
        goodput: { probe: { of: 'goodput' }, as: 'rate' },
        hit: { probe: { of: 'hits', node: 'cache' }, as: 'pct' },
        dbBusy: { probe: { of: 'busy', node: 'db' }, as: 'pct' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
        p99: { probe: { of: 'p99' }, as: 'ms' },
      },
      why: 'You built a URL shortener that answers {goodput} clicks a second. The cache answers {hit} of reads, the database is only {dbBusy} busy, {failing} of clicks fail, and the slowest requests take {p99}.',
    },
  ],
};
