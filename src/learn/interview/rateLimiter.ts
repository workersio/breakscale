import type { Question, Ref } from './types';
import {
  BIG_BUCKET,
  NOISY_FLOOD,
  SMALL_BUCKET,
  startDesign,
  toClumpy,
  toCrowd,
  toLocalLimiters,
  toOneLimiter,
  withLimiter,
  withShedder,
} from './rateLimiter.designs';

/* ------------------------------------------------------------------ *
 * "Design a rate limiter", the question and six steps.
 *
 * Every claim below is checked against the engine in rateLimiter.test.ts,
 * at several seeds. Copy never states a result: each `{name}` hole is a
 * reading taken when the step ticks.
 *
 * What the engine's limiter is: one token bucket per limiter part. It does
 * not tell clients apart, so a limit for one client is a limiter placed on
 * that client's own path. Steps 1 to 3 do that, and say so.
 * ------------------------------------------------------------------ */

const HELLO_RL: Ref = {
  text: 'Hello Interview: Distributed rate limiter',
  href: 'https://www.hellointerview.com/learn/system-design/problem-breakdowns/distributed-rate-limiter',
};
const STRIPE: Ref = {
  text: 'Stripe: Scaling your API with rate limiters',
  href: 'https://stripe.com/blog/rate-limiters',
};
const BYTEBYTEGO: Ref = {
  text: 'ByteByteGo: Design a Rate Limiter',
  href: 'https://bytebytego.com/courses/system-design-interview/design-a-rate-limiter',
};
const REDIS: Ref = {
  text: 'Redis: Build 5 rate limiters',
  href: 'https://redis.io/learn/howtos/ratelimiting',
};
const CLOUDFLARE: Ref = {
  text: 'Cloudflare: Counting things',
  href: 'https://blog.cloudflare.com/counting-things-a-lot-of-different-things/',
};
const RFC6585: Ref = {
  text: 'RFC 6585, section 4',
  href: 'https://www.rfc-editor.org/rfc/rfc6585.html#section-4',
};
const HELLO_PREPARE: Ref = {
  text: 'Hello Interview: how to prepare',
  href: 'https://www.hellointerview.com/learn/system-design/in-a-hurry/introduction',
};

export const RATE_LIMITER: Question = {
  id: 'rate-limiter',
  name: 'Design a rate limiter',
  blurb:
    'Stop one noisy client from sinking everyone, and see where the counting goes.',
  intro: {
    title: 'The question',
    headline: 'About 1 million rate-limit checks a second, per Hello Interview',
    does: [
      'Spot who is sending each request: user, IP or key.',
      'Let each send up to a set number, like 100 a minute.',
      'Turn away the extra, and let everyone else carry on.',
    ],
    how: {
      by: { text: 'Hello Interview', href: HELLO_RL.href },
      lines: [
        'Checking a request adds under 10 ms (a hundredth of a second).',
        'The limiter stays up. Hello Interview treats this as a core requirement.',
        'Every part of the system agreeing on a count at the same instant matters less. Hello Interview says slight delays in enforcing a limit across servers are acceptable.',
        'Rejected requests get the HTTP 429 answer ("Too Many Requests") with helpful headers (small notes sent along with the answer).',
      ],
    },
    quoted: [
      {
        by: 'Hello Interview assumes',
        say: 'about 1 million checks a second. One Redis (a fast in-memory store) handles roughly 50,000 to 100,000, so counters split over about 10.',
        ref: { text: 'Hello Interview', href: HELLO_RL.href },
      },
      {
        by: 'Cloudflare shows',
        say: "a limit of 50 a minute. 15 seconds in, last minute's 42 count at three quarters, plus 18 so far: 49.5.",
        ref: { text: 'Cloudflare', href: CLOUDFLARE.href },
      },
    ],
    method:
      'A limit is a rate, so divide a total by the seconds it covers. The simulator uses requests per second.',
    framing: {
      say: 'This teaches how busy systems behave. Interviews are a bonus: entry-level roles usually skip system design, says Hello Interview.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'noisy-client',
      name: 'A noisy client',
      ring: 'good',
      banner:
        'Two clients share one API server (the program that answers requests). One is about to send far too many.',
      predict: {
        ask: 'Does the well-behaved client feel the flood?',
        choices: [
          'No, it has its own requests',
          'Yes, it slows or fails too',
          'Only the noisy one fails',
        ],
        answer: 1,
      },
      act: {
        label: 'Flood the server',
        change: { kind: 'config', node: 'noisy', patch: NOISY_FLOOD },
      },
      watch: [
        {
          when: [
            { probe: { of: 'arriving', node: 'noisy' }, atLeast: 1500 },
            { probe: { of: 'served', node: 'good' }, below: 60 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'arriving', node: 'noisy' }, label: 'noisy client sending' },
        {
          probe: { of: 'arriving', node: 'good' },
          label: 'well-behaved client sending',
        },
        {
          probe: { of: 'served', node: 'good' },
          label: 'well-behaved client answered',
        },
        { probe: { of: 'p99' }, label: 'slowest 1 in 100 took' },
      ],
      facts: {
        noisyAsked: { probe: { of: 'arriving', node: 'noisy' }, as: 'rate' },
        goodAsked: { probe: { of: 'arriving', node: 'good' }, as: 'rate' },
        goodDone: {
          probe: { of: 'served', node: 'good' },
          as: 'rate',
          cap: 'goodAsked',
        },
        apiBusy: { probe: { of: 'busy', node: 'api' }, as: 'pct' },
        apiDone: { probe: { of: 'served', node: 'api' }, as: 'rate' },
      },
      why: 'The noisy client sent {noisyAsked} a second and the server finished only {apiDone}, so the well-behaved client got just {goodDone} of its {goodAsked}.',
      interviewers: {
        ask: 'Limit per user, per IP or per API key?',
        hint: 'Hello Interview lists all three. A school shares one IP, so an IP limit punishes everyone together. That part is general reasoning, not sourced.',
      },
    },
    {
      id: 'token-bucket',
      name: 'A token bucket',
      banner:
        'A token bucket gives each request a token and refills steadily. Empty means refused. We put one on the noisy path.',
      predict: {
        ask: 'How many noisy requests reach the server?',
        choices: ['About the limit', 'All it sends', 'About half'],
        answer: 0,
      },
      act: {
        label: 'Limit the noisy client',
        change: { kind: 'build', build: withLimiter },
      },
      watch: [
        {
          when: [
            { probe: { of: 'served', node: 'good' }, atLeast: 75 },
            { probe: { of: 'admitted', node: 'limiter' }, atLeast: 100 },
            { probe: { of: 'busy', node: 'api' }, below: 0.8 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'admitted', node: 'limiter' }, label: 'let through' },
        { probe: { of: 'refused', node: 'limiter' }, label: 'turned away' },
        { probe: { of: 'busy', node: 'api' }, label: 'API server busy' },
        {
          probe: { of: 'served', node: 'good' },
          label: 'well-behaved client answered',
        },
      ],
      facts: {
        admitted: { probe: { of: 'admitted', node: 'limiter' }, as: 'rate' },
        refused: { probe: { of: 'refused', node: 'limiter' }, as: 'rate' },
        limit: {
          probe: { of: 'setting', node: 'limiter', field: 'rateLimitRps' },
          as: 'rate',
        },
        apiBusy: { probe: { of: 'busy', node: 'api' }, as: 'pct' },
        goodDone: {
          probe: { of: 'served', node: 'good' },
          as: 'rate',
          cap: 'goodAsked',
        },
        goodAsked: { probe: { of: 'arriving', node: 'good' }, as: 'rate' },
      },
      why: 'The limit is {limit} a second: {admitted} got through and {refused} were turned away. The server fell to {apiBusy} busy, and the good client got {goodDone} of its {goodAsked}.',
      interviewers: {
        ask: 'Token bucket or sliding window? Why?',
        hint: 'A token bucket has two settings: average rate and burst size. Stripe and Hello Interview both pick it. Redis and Cloudflare cover window versions.',
      },
      whatIf: {
        label: 'Remove the limit',
        node: 'limiter',
        patch: { rateLimitRps: 10_000, burst: 10_000 },
        watch: [
          {
            when: [
              { probe: { of: 'served', node: 'good' }, below: 60 },
              { probe: { of: 'busy', node: 'api' }, atLeast: 0.6 },
            ],
            holdMs: 3000,
          },
        ],
        figs: [
          {
            probe: { of: 'served', node: 'good' },
            label: 'well-behaved client answered',
          },
          { probe: { of: 'busy', node: 'api' }, label: 'API server busy' },
          { probe: { of: 'p99' }, label: 'slowest 1 in 100 took' },
        ],
        facts: {
          goodDone: {
            probe: { of: 'served', node: 'good' },
            as: 'rate',
            cap: 'goodAsked',
          },
          goodAsked: { probe: { of: 'arriving', node: 'good' }, as: 'rate' },
          p99: { probe: { of: 'p99' }, as: 'ms' },
        },
        say: 'With no limit, the good client got just {goodDone} of its {goodAsked} a second, and the slowest 99 in 100 took {p99} or less.',
      },
    },
    {
      id: 'burst',
      name: 'Rate and burst',
      banner:
        'Rate is how fast tokens refill; burst is how many fit. This client sends in clumps, under the limit on average.',
      setup: toClumpy,
      predict: {
        ask: 'Small bucket, clumpy client. Does some traffic get refused?',
        choices: [
          'No, average is under the limit',
          'Yes, clumps overflow the bucket',
          'Only if the server is slow',
        ],
        answer: 1,
      },
      act: {
        label: 'Shrink the bucket',
        change: { kind: 'config', node: 'limiter', patch: SMALL_BUCKET },
      },
      watch: [
        {
          when: [
            { probe: { of: 'setting', node: 'limiter', field: 'burst' }, below: 10 },
            { probe: { of: 'refused', node: 'limiter' }, atLeast: 20 },
          ],
          holdMs: 4000,
        },
      ],
      figs: [
        { probe: { of: 'arriving', node: 'limiter' }, label: 'clumpy client sending' },
        { probe: { of: 'refused', node: 'limiter' }, label: 'turned away' },
        { probe: { of: 'busy', node: 'api' }, label: 'API server busy' },
      ],
      facts: {
        burst: {
          probe: { of: 'setting', node: 'limiter', field: 'burst' },
          as: 'count',
        },
        limit: {
          probe: { of: 'setting', node: 'limiter', field: 'rateLimitRps' },
          as: 'rate',
        },
        asked: { probe: { of: 'arriving', node: 'limiter' }, as: 'rate' },
        refused: { probe: { of: 'refused', node: 'limiter' }, as: 'rate' },
      },
      why: 'The bucket holds only {burst} tokens, so {refused} a second of {asked} were turned away, though the average is under the limit of {limit}.',
      interviewers: {
        ask: 'How do you pick bucket size and refill rate?',
        hint: 'ByteByteGo says tuning both is hard. Rate is your average; size is how big a clump you absorb. The simulator only has a token bucket.',
      },
      whatIf: {
        label: 'Make the bucket big again',
        node: 'limiter',
        patch: BIG_BUCKET,
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'limiter', field: 'burst' },
                atLeast: 60,
              },
              { probe: { of: 'refused', node: 'limiter' }, below: 10 },
            ],
            holdMs: 4000,
          },
        ],
        figs: [
          {
            probe: { of: 'arriving', node: 'limiter' },
            label: 'clumpy client sending',
          },
          { probe: { of: 'refused', node: 'limiter' }, label: 'turned away' },
        ],
        facts: {
          burst: {
            probe: { of: 'setting', node: 'limiter', field: 'burst' },
            as: 'count',
          },
          asked: { probe: { of: 'arriving', node: 'limiter' }, as: 'rate' },
          refused: { probe: { of: 'refused', node: 'limiter' }, as: 'rate' },
          admitted: { probe: { of: 'admitted', node: 'limiter' }, as: 'rate' },
          p99: { probe: { of: 'p99' }, as: 'ms' },
        },
        say: 'With room for {burst} tokens, {admitted} a second got through and {refused} were turned away. Clumps hit the server whole: the slowest 99 in 100 took {p99} or less.',
      },
    },
    {
      id: 'many-servers',
      name: 'Many servers',
      banner:
        'A load balancer (it shares requests between servers) sends this client to two servers. Each server counts on its own.',
      setup: toLocalLimiters,
      predict: {
        ask: 'Each server has its own limiter. How much passes in total?',
        choices: ['Same as one limiter', 'About double', 'About half'],
        answer: 1,
      },
      act: {
        label: 'Count in one place',
        change: { kind: 'build', build: toOneLimiter },
      },
      watch: [
        {
          when: [
            { probe: { of: 'admitted', node: 'limiter' }, atLeast: 80 },
            { probe: { of: 'arriving', node: 'limiter' }, atLeast: 400 },
          ],
          holdMs: 4000,
        },
      ],
      figs: [
        { probe: { of: 'arriving', node: 'limiter' }, label: 'client sending' },
        { probe: { of: 'admitted', node: 'limiter' }, label: 'let through' },
        { probe: { of: 'refused', node: 'limiter' }, label: 'turned away' },
      ],
      facts: {
        asked: { probe: { of: 'arriving', node: 'limiter' }, as: 'rate' },
        admitted: { probe: { of: 'admitted', node: 'limiter' }, as: 'rate' },
        limit: {
          probe: { of: 'setting', node: 'limiter', field: 'rateLimitRps' },
          as: 'rate',
        },
      },
      why: 'One limiter in front saw all {asked} a second and let through {admitted}, near its limit of {limit}. Separate counters each let through a full limit, about double.',
      interviewers: {
        ask: 'Limiter in each server, a service, or the gateway?',
        hint: 'Hello Interview prefers the gateway: it stops traffic early and needs no extra call. A separate service allows richer rules but adds a round trip.',
      },
      whatIf: {
        label: 'Crash a server',
        node: 'api2',
        fault: 'crash',
        watch: [
          {
            when: [
              { probe: { of: 'fault', node: 'api2', kind: 'crash' }, atLeast: 1 },
              { probe: { of: 'admitted', node: 'limiter' }, atLeast: 80 },
            ],
            holdMs: 4000,
          },
        ],
        figs: [
          { probe: { of: 'admitted', node: 'limiter' }, label: 'let through' },
          { probe: { of: 'busy', node: 'api' }, label: 'first server busy' },
          { probe: { of: 'failing' }, label: 'requests failing' },
        ],
        facts: {
          admitted: { probe: { of: 'admitted', node: 'limiter' }, as: 'rate' },
          apiBusy: { probe: { of: 'busy', node: 'api' }, as: 'pct' },
          limit: {
            probe: { of: 'setting', node: 'limiter', field: 'rateLimitRps' },
            as: 'rate',
          },
        },
        say: 'With the second server down, the single limiter still let through {admitted} a second. One count in front does not change.',
      },
    },
    {
      id: 'load-shedder',
      name: 'Shed load',
      banner:
        'A load shedder (a gate that drops the less important requests first) protects the whole system. Many people send at once.',
      setup: toCrowd,
      predict: {
        ask: 'Overload hits. What protects the important requests?',
        choices: [
          'A stricter limit per client',
          'A shedder drops the least important',
          'Neither helps',
        ],
        answer: 1,
      },
      act: {
        label: 'Swap in a load shedder',
        change: { kind: 'build', build: withShedder },
      },
      watch: [
        {
          when: [
            { probe: { of: 'highAdmitted', node: 'limiter' }, atLeast: 150 },
            { probe: { of: 'lowShed', node: 'limiter' }, atLeast: 300 },
          ],
          holdMs: 4000,
        },
      ],
      figs: [
        {
          probe: { of: 'highAdmitted', node: 'limiter' },
          label: 'important let through',
        },
        { probe: { of: 'highShed', node: 'limiter' }, label: 'important turned away' },
        {
          probe: { of: 'lowShed', node: 'limiter' },
          label: 'less important turned away',
        },
      ],
      facts: {
        highKept: { probe: { of: 'highAdmitted', node: 'limiter' }, as: 'rate' },
        highLost: { probe: { of: 'highShed', node: 'limiter' }, as: 'rate' },
        lowKept: { probe: { of: 'lowAdmitted', node: 'limiter' }, as: 'rate' },
        lowLost: { probe: { of: 'lowShed', node: 'limiter' }, as: 'rate' },
      },
      why: 'The shedder let {highKept} important requests a second through and turned away {highLost}. For the less important, it let {lowKept} through and turned away {lowLost}.',
      interviewers: {
        ask: "If the limiter's store dies, fail open or closed?",
        hint: 'The sources disagree. Stripe fails open so limiter errors never hit requests. Hello Interview fails closed, since failures happen at traffic spikes. It depends.',
      },
      whatIf: {
        label: 'Crash the shedder',
        node: 'limiter',
        fault: 'crash',
        watch: [
          {
            when: [
              { probe: { of: 'fault', node: 'limiter', kind: 'crash' }, atLeast: 1 },
              { probe: { of: 'failing' }, atLeast: 0.6 },
            ],
            holdMs: 3000,
          },
        ],
        figs: [
          { probe: { of: 'failing' }, label: 'requests failing' },
          {
            probe: { of: 'served', node: 'good' },
            label: 'well-behaved client answered',
          },
        ],
        facts: {
          failing: { probe: { of: 'failing' }, as: 'pct' },
        },
        say: 'With the shedder down, {failing} of all requests failed. A crashed gate here lets nothing through (failing closed). Some real systems let traffic through instead.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Per-client limits, a right-sized bucket, one count up front, and a shedder for overload. Give it a few seconds to settle.',
      watch: [
        {
          when: [
            { probe: { of: 'highAdmitted', node: 'limiter' }, atLeast: 150 },
            { probe: { of: 'served', node: 'good' }, atLeast: 85 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        {
          probe: { of: 'highAdmitted', node: 'limiter' },
          label: 'important let through',
        },
        {
          probe: { of: 'lowShed', node: 'limiter' },
          label: 'less important turned away',
        },
        {
          probe: { of: 'served', node: 'good' },
          label: 'well-behaved client answered',
        },
        { probe: { of: 'busy', node: 'api' }, label: 'API server busy' },
      ],
      facts: {
        highKept: { probe: { of: 'highAdmitted', node: 'limiter' }, as: 'rate' },
        lowLost: { probe: { of: 'lowShed', node: 'limiter' }, as: 'rate' },
        goodDone: {
          probe: { of: 'served', node: 'good' },
          as: 'rate',
          cap: 'goodAsked',
        },
        goodAsked: { probe: { of: 'arriving', node: 'good' }, as: 'rate' },
        apiBusy: { probe: { of: 'busy', node: 'api' }, as: 'pct' },
      },
      why: 'The shedder lets {highKept} important requests a second through and turns away {lowLost} less important ones. The good client gets {goodDone} of its {goodAsked}, and the API server is {apiBusy} busy.',
      wrapUp: {
        cannotShow: [
          {
            say: 'Only a token bucket exists here. Fixed window, sliding window log and sliding window counter are other ways to count; Redis compares five, and a fixed window can let about twice the limit through across a window boundary.',
            ref: REDIS,
          },
          {
            say: 'The race condition is not shown. Two requests can both read a count of 3 and both write 4. Fixes include an atomic increment, a Lua script (a small program that runs inside Redis in one step) and transactions, each with costs. The simulator has no Redis internals.',
            ref: BYTEBYTEGO,
          },
          {
            say: 'A crashed gate here refuses everything. Real systems may fail open and let traffic through, which Stripe does, and Stripe also rolls limiters out carefully with a dark launch (running the rule without enforcing it) and a kill switch.',
            ref: STRIPE,
          },
          {
            say: 'There are no 429 answers, Retry-After or X-RateLimit headers. 429 is defined in RFC 6585, where Retry-After is optional; the X-RateLimit headers are a convention with no single standard.',
            ref: RFC6585,
          },
          {
            say: "Splitting the limiter's own store over many machines, refilling tokens lazily when a request arrives, and expiring old counters are not modelled. The simulator's limiter also keeps one bucket, so it cannot give each user a bucket of their own.",
            ref: HELLO_RL,
          },
          {
            say: 'Stripe also limits how many requests a client may have running at once, which is a different limit from requests per second. The simulator does not model that.',
            ref: STRIPE,
          },
        ],
        reading: [
          {
            ref: STRIPE,
            note: 'The primary post: token buckets in Redis, four kinds of limiter, and failing open.',
          },
          {
            ref: HELLO_RL,
            note: 'Where the limiter lives, splitting Redis, and failing closed. Its user counts disagree, so ignore them.',
          },
          {
            ref: BYTEBYTEGO,
            note: 'The five algorithms and the race condition. It names Lua but does not explain it.',
          },
          {
            ref: REDIS,
            note: 'Runnable code for all five. It is a vendor tutorial, so it favours Redis.',
          },
          {
            ref: CLOUDFLARE,
            note: 'The sliding window counter with a measured error. Read it for the algorithm, not for claims about scale.',
          },
        ],
      },
    },
  ],
};
