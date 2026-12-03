import type { Question, Ref } from './types';
import {
  BIG_FARM,
  EDGE_BIG,
  FLOOD_RPS,
  backToHits,
  startDesign,
  withBurst,
  withCdn,
  withUploads,
} from './videoStreaming.designs';

/* ------------------------------------------------------------------ *
 * "Design a video streaming site", the question and six steps.
 *
 * In the engine a request is one small fetch (think one video chunk), not a
 * whole file. Object storage, the CDN and the encode farm are real parts, but
 * there are no file sizes, no bandwidth and no dollars, so the copy says "a
 * view" or "a chunk fetch" and never "a 4 GB video".
 *
 * Every claim below is checked against the engine in videoStreaming.test.ts,
 * at several seeds. Copy never states a result: each `{name}` hole is a
 * reading taken when the step ticks.
 * ------------------------------------------------------------------ */

const HELLO_YOUTUBE: Ref = {
  text: 'Hello Interview: Design YouTube',
  href: 'https://www.hellointerview.com/learn/system-design/problem-breakdowns/youtube',
};
const BYTEBYTEGO_YOUTUBE: Ref = {
  text: 'ByteByteGo: Design YouTube',
  href: 'https://bytebytego.com/courses/system-design-interview/design-youtube',
};
const NETFLIX_ISPS: Ref = {
  text: 'Netflix: How Netflix works with ISPs around the globe',
  href: 'https://about.netflix.com/en/news/how-netflix-works-with-isps-around-the-globe-to-deliver-a-great-viewing-experience',
};
const HELLO_PREPARE: Ref = {
  text: 'Hello Interview: how to prepare',
  href: 'https://www.hellointerview.com/learn/system-design/in-a-hurry/introduction',
};

export const VIDEO_STREAMING: Question = {
  id: 'video-streaming',
  name: 'Design a video streaming site',
  blurb: 'A flood of views and a trickle of heavy uploads, kept apart.',
  intro: {
    title: 'The question',
    headline: 'About 100 million views and 1 million uploads a day',
    does: [
      'Let someone upload a video.',
      'Let anyone watch an uploaded video.',
      'Skip comments, search and recommendations.',
    ],
    how: {
      by: { text: 'Hello Interview', href: HELLO_YOUTUBE.href },
      lines: [
        'Staying up matters more than every copy of the data agreeing at once. Hello Interview writes this as "availability > consistency".',
        'Video files are very large, so they cannot pass through ordinary app servers.',
        'Playback must work on a slow connection.',
        'An upload must be able to resume after a break.',
      ],
    },
    quoted: [
      {
        by: 'Hello Interview assumes',
        say: 'about 1 million uploads and 100 million views a day, roughly 100 views per upload.',
        ref: { text: 'Hello Interview', href: HELLO_YOUTUBE.href },
      },
      {
        by: 'ByteByteGo assumes',
        say: '5 million daily users, 5 videos each, and 10% uploading a 300 MB video a day. The sources disagree on file size.',
        ref: { text: 'ByteByteGo', href: BYTEBYTEGO_YOUTUBE.href },
      },
    ],
    method:
      "Divide a day's count by 86,400 to get a rate. One request here is one small chunk.",
    framing: {
      say: 'This path teaches how systems behave when busy. Interview practice is a bonus.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'origin',
      name: 'Everything from origin',
      ring: 'servers',
      banner:
        'Viewers ask video servers for chunks. The servers fetch each from object storage, a big cheap shelf for files, and wait.',
      predict: {
        ask: '600 chunk requests a second arrive. What gives out first?',
        choices: ['The video servers', 'Object storage', 'Neither, it copes'],
        answer: 0,
      },
      act: {
        label: `Send ${FLOOD_RPS} chunk requests a second`,
        change: { kind: 'config', node: 'viewers', patch: { rps: FLOOD_RPS } },
      },
      watch: [
        {
          when: [
            { probe: { of: 'waiting', node: 'servers' }, atLeast: 40 },
            { probe: { of: 'failing' }, atLeast: 0.3 },
          ],
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'waiting', node: 'servers' }, label: 'waiting at the servers' },
        { probe: { of: 'busy', node: 'blobs' }, label: 'storage busy' },
        { probe: { of: 'failing' }, label: 'requests failing' },
        { probe: { of: 'goodput' }, label: 'answered a second' },
      ],
      facts: {
        first: { first: true },
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        offeredRps: { probe: { of: 'load' }, as: 'rate' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
        storeBusy: { probe: { of: 'busy', node: 'blobs' }, as: 'pct' },
      },
      why: 'The {first} filled up first. {goodputRps} of {offeredRps} requests a second got answered and {failing} failed, while storage was only {storeBusy} busy.',
      interviewers: {
        ask: 'Why not push big uploads through your app servers?',
        hint: 'Both sources hand the client a presigned URL, a time-limited upload address, so files go straight to storage. The simulator cannot show this.',
      },
      whatIf: {
        label: 'Kill object storage',
        node: 'blobs',
        fault: 'crash',
        watch: [
          {
            when: [
              { probe: { of: 'fault', node: 'blobs', kind: 'crash' }, atLeast: 1 },
              { probe: { of: 'failing' }, atLeast: 0.9 },
            ],
            holdMs: 1000,
          },
        ],
        figs: [
          { probe: { of: 'failing' }, label: 'requests failing' },
          { probe: { of: 'goodput' }, label: 'answered a second' },
        ],
        facts: { failing: { probe: { of: 'failing' }, as: 'pct' } },
        say: 'With storage down, {failing} of plays failed. Every view leaned on one shelf.',
      },
    },
    {
      id: 'cdn',
      name: 'A CDN',
      banner:
        'A CDN (content delivery network) is a set of caches near viewers. Popular chunks come from the closest one.',
      predict: {
        ask: 'With 16 of 64 videos cached, how many views reach servers?',
        choices: ['Nearly all of them', 'About half', 'A small share'],
        answer: 2,
      },
      act: {
        label: 'Put a CDN in front',
        change: { kind: 'build', build: withCdn },
      },
      watch: [
        {
          when: [
            { probe: { of: 'hits', node: 'cdn' }, atLeast: 0.6 },
            { probe: { of: 'failing' }, below: 0.02 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'hits', node: 'cdn' }, label: 'answered by the CDN' },
        { probe: { of: 'arriving', node: 'servers' }, label: 'reaching the servers' },
        { probe: { of: 'failing' }, label: 'requests failing' },
      ],
      facts: {
        cdnHit: { probe: { of: 'hits', node: 'cdn' }, as: 'pct' },
        originArr: { probe: { of: 'arriving', node: 'servers' }, as: 'rate' },
        offeredRps: { probe: { of: 'load' }, as: 'rate' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'The CDN answered {cdnHit} of views, so only {originArr} requests a second reached the servers, down from {offeredRps}. Failures fell to {failing}.',
      interviewers: {
        ask: 'How does the player keep playing on a bad network?',
        hint: 'Both sources cut video into short pieces and list the qualities in a manifest, so the player can switch between pieces. The simulator cannot show this.',
      },
      whatIf: {
        label: 'Restart the CDN',
        node: 'cdn',
        fault: 'restart',
        opts: { downMs: 2000 },
        watch: [
          { when: [{ probe: { of: 'failing' }, atLeast: 0.5 }] },
          {
            when: [
              { probe: { of: 'fault', node: 'cdn', kind: 'restart' }, below: 1 },
              { probe: { of: 'cachedKeys', node: 'cdn' }, atLeast: 12 },
              { probe: { of: 'failing' }, below: 0.02 },
            ],
          },
        ],
        figs: [
          { probe: { of: 'failing' }, label: 'requests failing' },
          { probe: { of: 'cachedKeys', node: 'cdn' }, label: 'videos in the CDN' },
          { probe: { of: 'arriving', node: 'servers' }, label: 'reaching the servers' },
        ],
        facts: {
          failPeak: { probe: { of: 'failing' }, as: 'pct', peak: true },
          keys: { probe: { of: 'cachedKeys', node: 'cdn' }, as: 'count' },
        },
        say: 'While it was down, up to {failPeak} of views failed. It came back empty and refilled to {keys} videos.',
      },
    },
    {
      id: 'long-tail',
      name: 'The long tail',
      banner:
        'A few videos are hits and most are a long tail. A cache fits only so many, so it helps the hits.',
      predict: {
        ask: 'Views now spread evenly. What happens to the hit rate?',
        choices: ['It stays high', 'It falls a lot', 'It rises'],
        answer: 1,
      },
      act: {
        label: 'Spread views over all videos',
        change: { kind: 'config', node: 'viewers', patch: { keySkew: 0 } },
      },
      watch: [
        {
          when: [
            { probe: { of: 'hits', node: 'cdn' }, below: 0.4 },
            { probe: { of: 'failing' }, atLeast: 0.15 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'hits', node: 'cdn' }, label: 'answered by the CDN' },
        { probe: { of: 'arriving', node: 'servers' }, label: 'reaching the servers' },
        { probe: { of: 'failing' }, label: 'requests failing' },
      ],
      facts: {
        cdnHit: { probe: { of: 'hits', node: 'cdn' }, as: 'pct' },
        originArr: { probe: { of: 'arriving', node: 'servers' }, as: 'rate' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'The CDN answered only {cdnHit} of views, so {originArr} a second hit the origin and {failing} failed.',
      interviewers: {
        ask: 'How do you keep CDN cost down?',
        hint: 'ByteByteGo serves only popular videos from the CDN, encodes rare ones on demand and sends regional hits to their region. Big companies may build their own CDN.',
      },
      whatIf: {
        label: 'Give the CDN more room',
        node: 'cdn',
        patch: { cacheKeys: EDGE_BIG },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'cdn', field: 'cacheKeys' },
                atLeast: EDGE_BIG,
              },
              { probe: { of: 'hits', node: 'cdn' }, atLeast: 0.6 },
              { probe: { of: 'failing' }, below: 0.02 },
            ],
            holdMs: 3000,
          },
        ],
        figs: [
          { probe: { of: 'hits', node: 'cdn' }, label: 'answered by the CDN' },
          { probe: { of: 'arriving', node: 'servers' }, label: 'reaching the servers' },
          { probe: { of: 'failing' }, label: 'requests failing' },
        ],
        facts: { cdnHit: { probe: { of: 'hits', node: 'cdn' }, as: 'pct' } },
        say: 'The hit rate came back to {cdnHit}. The price is more storage at every edge, which the engine does not price.',
      },
    },
    {
      id: 'encode',
      name: 'Uploads and encoding',
      banner:
        'Now uploads. Each is encoded into several versions, called renditions, through a queue, a waiting line, to a farm of encoders.',
      setup: backToHits,
      predict: {
        ask: 'One upload finishes encoding at 4 renditions. How many files reach storage?',
        choices: ['1', '4', '16'],
        answer: 1,
      },
      act: {
        label: 'Add uploads, a queue and encoders',
        change: { kind: 'build', build: withUploads },
      },
      watch: [
        {
          when: [
            { probe: { of: 'served', node: 'farm' }, atLeast: 0.5 },
            { probe: { of: 'output', node: 'farm' }, atLeast: 3 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'served', node: 'farm' }, label: 'jobs finished a second' },
        { probe: { of: 'output', node: 'farm' }, label: 'files sent to storage' },
        { probe: { of: 'failing' }, label: 'requests failing' },
      ],
      facts: {
        jobRate: { probe: { of: 'served', node: 'farm' }, as: 'rate' },
        outputRate: { probe: { of: 'output', node: 'farm' }, as: 'rate' },
        renditions: {
          probe: { of: 'setting', node: 'farm', field: 'renditions' },
          as: 'count',
        },
      },
      why: 'The farm finished {jobRate} jobs a second but sent {outputRate} files a second to storage. One upload became {renditions} stored files.',
      interviewers: {
        ask: 'Why split a video into pieces before encoding?',
        hint: 'Hello Interview encodes the pieces in parallel on many workers, then stitches them. ByteByteGo cuts where each piece plays alone. The simulator treats a job as one unit.',
      },
      whatIf: {
        label: 'Make one version per upload',
        node: 'farm',
        patch: { renditions: 1 },
        watch: [
          {
            when: [
              { probe: { of: 'setting', node: 'farm', field: 'renditions' }, below: 2 },
              { probe: { of: 'served', node: 'farm' }, atLeast: 0.5 },
              { probe: { of: 'output', node: 'farm' }, atLeast: 0.5, below: 3.5 },
            ],
          },
        ],
        figs: [
          { probe: { of: 'served', node: 'farm' }, label: 'jobs finished a second' },
          { probe: { of: 'output', node: 'farm' }, label: 'files sent to storage' },
        ],
        facts: { outputRate: { probe: { of: 'output', node: 'farm' }, as: 'rate' } },
        say: 'Storage writes fell to {outputRate} a second. Fewer versions save space, but slow connections get one quality.',
      },
    },
    {
      id: 'burst',
      name: 'An upload burst',
      banner:
        'Uploads arrive in waves. The queue soaks up a wave while the farm catches up. Add encoders if the line keeps growing.',
      setup: withBurst,
      predict: {
        ask: 'With uploads surging, what does the line do once we add encoders?',
        choices: [
          'It never builds up',
          'It grows, then empties',
          'It keeps growing anyway',
        ],
        answer: 1,
      },
      act: {
        label: 'Add more encoders',
        change: { kind: 'config', node: 'farm', patch: { instances: BIG_FARM } },
      },
      watch: [
        {
          when: [{ probe: { of: 'waiting', node: 'encodeq' }, below: 5 }],
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'waiting', node: 'encodeq' }, label: 'jobs waiting' },
        { probe: { of: 'served', node: 'farm' }, label: 'jobs finished a second' },
        { probe: { of: 'failing' }, label: 'requests failing' },
      ],
      facts: {
        queuePeak: {
          probe: { of: 'waiting', node: 'encodeq' },
          as: 'count',
          peak: true,
        },
        queueNow: { probe: { of: 'waiting', node: 'encodeq' }, as: 'count' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'The line peaked at {queuePeak} jobs, then fell to {queueNow} with more encoders. {failing} of requests failed.',
      interviewers: {
        ask: 'How do you know when to add encoders?',
        hint: 'Hello Interview scales workers with the length of the job queue. ByteByteGo uses queues so each stage runs without waiting for the one before.',
      },
      whatIf: {
        label: 'Stall the encode farm',
        node: 'farm',
        fault: 'pause',
        opts: { pauseMs: 20_000 },
        watch: [
          {
            when: [
              { probe: { of: 'fault', node: 'farm', kind: 'pause' }, atLeast: 1 },
              { probe: { of: 'waiting', node: 'encodeq' }, atLeast: 30 },
            ],
          },
        ],
        figs: [
          { probe: { of: 'waiting', node: 'encodeq' }, label: 'jobs waiting' },
          { probe: { of: 'failing' }, label: 'requests failing' },
        ],
        facts: {
          queueNow: { probe: { of: 'waiting', node: 'encodeq' }, as: 'count' },
          failing: { probe: { of: 'failing' }, as: 'pct' },
        },
        say: 'Uploads were still accepted and the line grew to {queueNow}. New videos stay unwatchable until encoding resumes. Viewers saw {failing} failing.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Views go through a CDN, and only misses reach the servers. Uploads take their own path through a queue to the farm.',
      watch: [
        {
          when: [
            { probe: { of: 'hits', node: 'cdn' }, atLeast: 0.6 },
            { probe: { of: 'failing' }, below: 0.02 },
            { probe: { of: 'waiting', node: 'encodeq' }, below: 5 },
          ],
          holdMs: 3000,
        },
      ],
      figs: [
        { probe: { of: 'hits', node: 'cdn' }, label: 'answered by the CDN' },
        { probe: { of: 'arriving', node: 'servers' }, label: 'reaching the servers' },
        { probe: { of: 'waiting', node: 'encodeq' }, label: 'jobs waiting' },
        { probe: { of: 'failing' }, label: 'requests failing' },
      ],
      facts: {
        cdnHit: { probe: { of: 'hits', node: 'cdn' }, as: 'pct' },
        originArr: { probe: { of: 'arriving', node: 'servers' }, as: 'rate' },
        offeredRps: { probe: { of: 'load' }, as: 'rate' },
        queueNow: { probe: { of: 'waiting', node: 'encodeq' }, as: 'count' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: 'Final numbers: the CDN answers {cdnHit} of views, so {originArr} requests a second reach the servers. {queueNow} jobs wait and {failing} fail.',
      wrapUp: {
        cannotShow: [
          {
            say: 'Resumable, chunked uploads are not modelled. The client splits the file into chunks, tracks which arrived and carries on after a break. Hello Interview describes about 5 to 10 MB chunks checked against the storage service. The engine has no file sizes and no partial transfers.',
            ref: HELLO_YOUTUBE,
          },
          {
            say: 'Presigned upload URLs are not modelled. Both sources send the file straight to storage on a time-limited address. The engine has no tokens or URLs.',
            ref: BYTEBYTEGO_YOUTUBE,
          },
          {
            say: 'Adaptive bitrate streaming and manifests are not modelled, so the player never switches quality mid-play. ByteByteGo names protocols such as MPEG-DASH and Apple HLS. Hello Interview does not.',
            ref: BYTEBYTEGO_YOUTUBE,
          },
          {
            say: "Dollar cost and bandwidth are not modelled. The simulator reports requests reaching the origin, which is a stand-in, not a bill. ByteByteGo's cost figure is arithmetic from its own assumptions.",
            ref: BYTEBYTEGO_YOUTUBE,
          },
          {
            say: "The encode job graph is not modelled. Both sources describe splitting, parallel segment encoding, thumbnails, watermarks, manifests and a scheduler. The engine's farm runs one job per upload, and a job a crashed farm had picked up simply fails, with no retry.",
            ref: HELLO_YOUTUBE,
          },
          {
            say: "Filling caches ahead of time is not modelled. Netflix describes copying content to its servers during quiet hours, using popularity models, once to a region and then out to servers inside ISPs. The engine's CDN fills only on demand. That is a description of Netflix, not a recipe either source claims for other sites.",
            ref: NETFLIX_ISPS,
          },
          {
            say: 'Metadata storage, copyright protection and encryption are not modelled. Hello Interview keeps video details in a wide-column store keyed by video ID, and ByteByteGo covers digital rights management and watermarks.',
            ref: HELLO_YOUTUBE,
          },
        ],
        reading: [
          {
            ref: BYTEBYTEGO_YOUTUBE,
            note: 'Estimates with a CDN cost, the encode job graph, and a short section on the popular versus long tail cost tricks. Its numbers are teaching assumptions.',
          },
          {
            ref: HELLO_YOUTUBE,
            note: 'Chunked resumable uploads, the segment pipeline, and hot videos on the metadata store. It does not discuss cost or the long tail.',
          },
          {
            ref: NETFLIX_ISPS,
            note: 'A first-party description of a purpose-built CDN placed inside ISPs and filled off-peak. It is about Netflix, not a general rule.',
          },
        ],
      },
    },
  ],
};
