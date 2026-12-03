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
        'A URL shortener turns a long web address into a short link. Each click asks our API server (the program that answers it) where the link points, and the server looks it up in a database.',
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
    },
    {
      id: 'more-servers',
      name: 'More servers',
      banner:
        'API servers do not remember anything between clicks, so we can add more of them. A load balancer shares the clicks out between them.',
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
    },
    {
      id: 'cache',
      name: 'A cache',
      banner:
        'A few short links are far more popular than the rest, as in real traffic. A cache keeps their answers in fast memory, so most clicks never reach the database.',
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
        say: 'In this design every click goes through the cache, so while it was down up to {failPeak} of clicks failed. It came back empty and has refilled to {keys} links. Real systems let clicks fall back to the database, which then takes the rush.',
      },
    },
    {
      id: 'click-counts',
      name: 'Counting clicks',
      banner:
        'We also count every click. Counts come in bursts, and now they go straight into the database. A queue is a waiting line that holds a burst, and a worker (a program that does the queued jobs) passes the counts on.',
      setup: withClicks,
      predict: {
        ask: 'We add a queue and a worker. What will the database see when a burst arrives?',
        choices: ['A steady trickle', 'The whole burst at once', 'Nothing at all'],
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
        label: 'What if the worker freezes for a bit?',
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
          {
            probe: { of: 'turnedAway', node: 'queue' },
            label: 'counts dropped a second',
          },
          { probe: { of: 'failing' }, label: 'clicks failing' },
        ],
        facts: {
          waiting: { probe: { of: 'waiting', node: 'queue' }, as: 'count' },
          failing: { probe: { of: 'failing' }, as: 'pct' },
        },
        say: 'While the worker was frozen, the queue held at least {waiting} counts. Clicks kept working, with {failing} failing. The counts drain once the worker is back.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Clicks go through a load balancer and a cache, and only the clicks the cache lacks reach the database. The worker is the slowest part, and the queue evens that out. Give it a few seconds to settle.',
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
        { probe: { of: 'failing' }, label: 'clicks failing' },
        { probe: { of: 'hits', node: 'cache' }, label: 'answered by the cache' },
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        { probe: { of: 'p99' }, label: 'slowest 1 in 100' },
      ],
      facts: {
        hit: { probe: { of: 'hits', node: 'cache' }, as: 'pct' },
        dbBusy: { probe: { of: 'busy', node: 'db' }, as: 'pct' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
        p99: { probe: { of: 'p99' }, as: 'ms' },
      },
      why: 'Final numbers: the cache answers {hit} of clicks, {failing} of clicks fail, and 99 in 100 clicks finish within {p99}. The database is {dbBusy} busy.',
    },
  ],
};
