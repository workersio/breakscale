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
    does: [
      'Work out who is sending each request: a user, an IP address or an API key.',
      'Let each of them send up to a set number of requests in a given time, such as 100 a minute.',
      'Turn away the rest with a "too many requests" answer, and let everyone else carry on.',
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
        say: 'about 1 million requests a second to check. It estimates one Redis (a fast in-memory store, often used for counters) handles roughly 50,000 to 100,000 limit checks a second, so the counters need to be split over around 10 of them. It calls these rough estimates.',
        ref: { text: 'Hello Interview', href: HELLO_RL.href },
      },
      {
        by: 'Cloudflare shows',
        say: 'a limit of 50 requests a minute. 15 seconds into a minute, a client has made 42 requests in the last whole minute and 18 so far in this one. Counting the last minute at three quarters of its weight gives 42 x 0.75 + 18 = 49.5, one request short of the limit.',
        ref: { text: 'Cloudflare', href: CLOUDFLARE.href },
      },
    ],
    method:
      'A limit is a rate (requests per second or per minute), so the sums are the same as everywhere else: divide a total by the seconds it covers. The simulator uses requests per second throughout.',
    framing: {
      say: 'This path teaches how systems behave when they get busy. Interview practice is a bonus: Hello Interview says entry-level roles usually do not include a system design interview.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'noisy-client',
      name: 'A noisy client',
      banner:
        'Two clients (programs or people that send requests) use one API server (the program that answers them). One of them is about to send far more than it should. Watch what the well-behaved one notices.',
      predict: {
        ask: 'The noisy client floods the server. Does the well-behaved client notice?',
        choices: [
          'No, it has its own requests',
          'Yes, it gets slow or fails too',
          'Only the noisy one fails',
        ],
        answer: 1,
      },
      act: {
        label: 'Let the noisy client flood the server',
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
        goodDone: { probe: { of: 'served', node: 'good' }, as: 'rate' },
        apiBusy: { probe: { of: 'busy', node: 'api' }, as: 'pct' },
        apiDone: { probe: { of: 'served', node: 'api' }, as: 'rate' },
      },
      why: "The noisy client sent {noisyAsked} requests a second and the server could only finish {apiDone}. It is {apiBusy} full, so the well-behaved client was answered at only {goodDone} a second though it sends {goodAsked}. They share the same slots, so one client can use up everyone else's.",
      interviewers: {
        ask: 'Do you limit per user, per IP address or per API key? What about many users behind one shared IP address?',
        hint: 'Hello Interview lists user ID, IP address and API key as ways to identify a client. Many people can share one address (an office, a school), so an IP limit can punish them together. That last point is general reasoning, not from one of the sources.',
      },
    },
    {
      id: 'token-bucket',
      name: 'A token bucket',
      banner:
        "A rate limiter turns away a client's extra requests the moment they arrive. One way to build it is a token bucket: a bucket holds tokens, every request takes one, and tokens drop back in at a steady rate. An empty bucket means refused. The simulator's limiter does not tell clients apart, so we put one on the noisy client's own path.",
      predict: {
        ask: 'The limiter has a fixed limit a second, and the noisy client sends far more than that. How many requests from it reach the server?',
        choices: [
          'About as many as the limit allows',
          'About as many as the client sends',
          'About half of what it sends',
        ],
        answer: 0,
      },
      act: {
        label: "Put a rate limiter on the noisy client's path",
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
        { probe: { of: 'busy', node: 'api' }, label: 'API server full' },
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
        goodDone: { probe: { of: 'served', node: 'good' }, as: 'rate' },
        goodAsked: { probe: { of: 'arriving', node: 'good' }, as: 'rate' },
      },
      why: "The limiter's rate is {limit} a second. It let through {admitted} and turned away {refused} a second at once, so the API server dropped to {apiBusy} full. The well-behaved client is answered at {goodDone} a second again, close to the {goodAsked} it sends. The top bar's Failing now counts the requests turned away on purpose, so it can look worse while the system is healthier.",
      interviewers: {
        ask: 'Token bucket or sliding window? Why?',
        hint: 'A token bucket has two separate settings: the average rate and how big a burst it allows. Stripe and Hello Interview both pick it. Redis and Cloudflare cover the window versions.',
      },
      whatIf: {
        label: 'What if there is no limit?',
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
          { probe: { of: 'busy', node: 'api' }, label: 'API server full' },
          { probe: { of: 'p99' }, label: 'slowest 1 in 100 took' },
        ],
        facts: {
          goodDone: { probe: { of: 'served', node: 'good' }, as: 'rate' },
          goodAsked: { probe: { of: 'arriving', node: 'good' }, as: 'rate' },
          p99: { probe: { of: 'p99' }, as: 'ms' },
        },
        say: 'With the limit lifted, the well-behaved client was answered at only {goodDone} a second though it sends {goodAsked}, and the slowest 99 in 100 requests took {p99} or less.',
      },
    },
    {
      id: 'burst',
      name: 'Rate and burst',
      banner:
        'A token bucket has two settings. The rate is how fast tokens come back, the long-run average. The burst is how many tokens the bucket holds, so how many requests can arrive at once. Now the noisy client averages less than the rate, but it sends its requests in clumps (many at the same moment).',
      setup: toClumpy,
      predict: {
        ask: 'The client averages under the limit, but its requests come in clumps. We make the bucket smaller than a clump. Does the limiter turn some away?',
        choices: [
          'No, the average is under the limit',
          'Yes, a clump bigger than the bucket is partly refused',
          'Only if the server is slow',
        ],
        answer: 1,
      },
      act: {
        label: 'Make the bucket small',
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
        { probe: { of: 'busy', node: 'api' }, label: 'API server full' },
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
      why: 'With room for only {burst} tokens, {refused} a second of the {asked} the client sent were turned away, though its average is under the limit of {limit}. A clump bigger than the bucket is cut off.',
      interviewers: {
        ask: 'How do you pick the bucket size and the refill rate?',
        hint: 'ByteByteGo says tuning the two is hard. The rate is the average you want to allow; the size is how rough a clump you will absorb. Redis also describes the fixed window, which can pass about twice the limit across a window boundary. The simulator only has a token bucket.',
      },
      whatIf: {
        label: 'What if the bucket is big again?',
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
        say: 'With room for {burst} tokens, the limiter let {admitted} a second through of the {asked} sent and turned away {refused}. A bucket big enough for a clump lets it all in. The cost is that the server takes each clump at once: the slowest 99 in 100 requests took {p99} or less.',
      },
    },
    {
      id: 'many-servers',
      name: 'Many servers',
      banner:
        'Real systems have several servers behind a load balancer (a program that shares requests out between them). If every server keeps its own count, each only sees its own share of a client, so each lets that share through. Here a busy client is sent to two servers, with a limiter on each.',
      setup: toLocalLimiters,
      predict: {
        ask: 'Each server has its own limiter with the same limit, and the client sends far more than that. Compared with one limiter of that size for everything, how much gets through? (Add up the two let-through figures on the canvas.)',
        choices: ['The same as one limiter', 'About double', 'About half'],
        answer: 1,
      },
      act: {
        label: 'Count in one place, in front of the load balancer',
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
      why: 'One limiter in front saw all {asked} requests a second the client sent and let through {admitted}, against its limit of {limit}. With a counter on each server, each one only saw its own share and let through up to its own full limit of {limit}. Before you pressed the button the two let-through figures together were close to double what one limiter lets through.',
      interviewers: {
        ask: 'Where does the limiter live: in each server, in a separate service, or in the gateway?',
        hint: 'Hello Interview prefers the gateway: it stops traffic before the app servers and needs no extra call. A separate service gives richer rules but adds a round trip to every request.',
      },
      whatIf: {
        label: 'What if a server crashes?',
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
          { probe: { of: 'busy', node: 'api' }, label: 'first server full' },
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
        say: 'With the second server down, the single limiter still let through {admitted} a second, against its limit of {limit}, and the first server was {apiBusy} full. One count in front does not change when a server goes away.',
      },
    },
    {
      id: 'load-shedder',
      name: 'Shed load',
      banner:
        'A limiter is about one client being fair. Overload is about the whole system. Now lots of different people send at once, some more important than others, and the gate is set to what the servers can safely take. A load shedder (a gate that turns away the less important requests first) decides who is dropped, instead of picking at random.',
      setup: toCrowd,
      predict: {
        ask: 'Too much traffic arrives, and a plain limiter drops requests without caring which. What protects the important requests better?',
        choices: [
          'A stricter limit for each client',
          'A load shedder that drops the less important first',
          'Neither makes a difference',
        ],
        answer: 1,
      },
      act: {
        label: 'Swap the limiter for a load shedder',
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
      why: 'The shedder let {highKept} important requests a second through and turned away {highLost} of them. It let {lowKept} less important ones through and turned away {lowLost}. A plain limiter at the same rate, as this step opened, turned away more than half of all requests and did not look at which were important.',
      interviewers: {
        ask: "If the limiter's own store dies, do you fail open or fail closed?",
        hint: 'The sources disagree. Stripe says limiter errors must not affect requests, so it fails open. Hello Interview argues for failing closed, because limiter failures often happen at traffic spikes. It depends on what the endpoint protects.',
      },
      whatIf: {
        label: 'What if the shedder crashes?',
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
        say: 'With the shedder down, {failing} of all requests failed. In the simulator a crashed gate lets nothing through, which is called failing closed. Some real systems choose to let traffic through instead.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Each client with its own limit, a bucket sized for its bursts, one count in front of the servers, and a shedder for overall overload. Give it a few seconds to settle.',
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
        { probe: { of: 'busy', node: 'api' }, label: 'API server full' },
      ],
      facts: {
        highKept: { probe: { of: 'highAdmitted', node: 'limiter' }, as: 'rate' },
        lowLost: { probe: { of: 'lowShed', node: 'limiter' }, as: 'rate' },
        goodDone: { probe: { of: 'served', node: 'good' }, as: 'rate' },
        goodAsked: { probe: { of: 'arriving', node: 'good' }, as: 'rate' },
        apiBusy: { probe: { of: 'busy', node: 'api' }, as: 'pct' },
      },
      why: 'Final numbers: the shedder lets {highKept} important requests a second through and turns away {lowLost} less important ones, the well-behaved client is answered at {goodDone} a second against the {goodAsked} it sends (each is read over a short window, so they can differ a little), and the API server is {apiBusy} full.',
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
