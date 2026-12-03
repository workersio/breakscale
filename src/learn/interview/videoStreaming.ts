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
    does: [
      'Let someone upload a video.',
      'Let anyone watch a video that was uploaded.',
      'Comments, recommendations, search and subscriptions are left out, as both sources below leave them out.',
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
        say: 'about 1 million uploads a day and 100 million views a day, with videos tens of GB each. That is about 12 uploads a second and about 1,160 views a second, so roughly 100 views for every upload.',
        ref: { text: 'Hello Interview', href: HELLO_YOUTUBE.href },
      },
      {
        by: 'ByteByteGo assumes',
        say: '5 million daily users who watch 5 videos each, and 10% of users uploading one 300 MB video a day. That is 150 TB of new storage a day. It prices streaming at $0.02 per GB from one region, about $150,000 a day, and says these numbers rest on assumptions to confirm with the interviewer. It caps a file at 1 GB, where Hello Interview says tens of GB. The sources disagree here.',
        ref: { text: 'ByteByteGo', href: BYTEBYTEGO_YOUTUBE.href },
      },
    ],
    method:
      'To get a rate, divide what happens in a day by 86,400, the seconds in a day. To get storage, multiply how many by how big. Both sources agree that views far outnumber uploads and that the cost of delivering video (bandwidth) is the bill that hurts. In this lesson one request is one small fetch, like one chunk of a video, so the simulator shows load and waiting, not file sizes or money.',
    framing: {
      say: 'This path teaches how systems behave when they get busy. Interview practice is a bonus: Hello Interview says entry-level roles usually do not include a system design interview.',
      ref: HELLO_PREPARE,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'origin',
      name: 'Every view from the origin',
      banner:
        'Here is the simplest design. Viewers ask video servers for a chunk of a video, and the servers fetch it from object storage, a big cheap shelf for files. Each fetch from storage takes a while, and the server waits the whole time.',
      predict: {
        ask: 'We are about to send 600 chunk requests a second. What gives out first?',
        choices: ['The video servers', 'Object storage', 'Neither, it copes fine'],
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
        { probe: { of: 'busy', node: 'blobs' }, label: 'storage full' },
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
      why: 'The {first} filled up first. {goodputRps} of {offeredRps} requests a second were answered and {failing} failed. Object storage was only {storeBusy} full.',
      interviewers: {
        ask: 'Why not send big uploads and downloads through your app servers?',
        hint: 'Both sources hand the client a time-limited upload address (a presigned URL), so the file goes straight to storage and the app servers only deal with small requests. The simulator cannot show this.',
      },
      whatIf: {
        label: 'What if object storage goes down?',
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
        say: 'With storage down, {failing} of plays failed. Every view depended on the one shelf.',
      },
    },
    {
      id: 'cdn',
      name: 'A CDN',
      banner:
        'A CDN, or content delivery network, is a set of caches spread near viewers. A copy of a popular chunk is served from the nearest one without touching your servers.',
      predict: {
        ask: 'A few videos get most of the views. With a CDN that holds the 16 most recently used of the 64 videos, how many views reach the video servers?',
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
      why: 'The CDN answered {cdnHit} of views. Only {originArr} requests a second reached the video servers, down from {offeredRps}. Failures dropped to {failing}.',
      interviewers: {
        ask: "How does the viewer's player pick a quality and keep playing on a bad network?",
        hint: 'Both sources describe a video cut into short pieces, with a list (a manifest) of the qualities available, so the player can switch between pieces. The simulator cannot show this.',
      },
      whatIf: {
        label: 'What if the CDN restarts?',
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
        say: 'In this design every view goes through the CDN, so while it was down up to {failPeak} of views failed. It came back empty and refilled to {keys} videos.',
      },
    },
    {
      id: 'long-tail',
      name: 'Hits and the long tail',
      banner:
        'Real sites have a few hits and a very long tail of videos almost nobody watches. A cache can only hold so many videos, so it works for the hits and not for the tail.',
      predict: {
        ask: "Now viewers spread their views evenly over all the videos. What happens to the CDN's hit rate?",
        choices: ['It stays high', 'It falls a lot', 'It rises'],
        answer: 1,
      },
      act: {
        label: 'Spread views evenly over all videos',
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
      why: 'With views spread evenly, the CDN answered only {cdnHit} of them and {originArr} a second reached the origin. {failing} failed.',
      interviewers: {
        ask: 'How do you keep CDN cost down?',
        hint: 'ByteByteGo serves only the most popular videos from the CDN and the rest from its own servers, encodes rarely watched videos on demand, sends regionally popular videos only to their region, and uses viewing history to decide. Large companies may build their own CDN with ISPs.',
      },
      whatIf: {
        label: 'What if the CDN had room for more videos?',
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
        say: 'A bigger edge brought the hit rate back to {cdnHit}. The price is more storage held at every edge, which the engine does not put a dollar figure on.',
      },
    },
    {
      id: 'encode',
      name: 'Uploads and the encode farm',
      banner:
        'Viewers are back to a few hits. Now uploads. When someone uploads a video, we encode it (convert it) into several versions, small and big, for slow and fast connections. Each version is a rendition. The work goes into a queue, a waiting line, and a farm of encoders takes jobs from it.',
      setup: backToHits,
      predict: {
        ask: 'One upload finishes encoding at 4 renditions. How many files land in storage?',
        choices: ['1', '4', '16'],
        answer: 1,
      },
      act: {
        label: 'Add uploads, an encode queue and an encode farm',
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
        ask: 'Why split a video into short pieces before encoding?',
        hint: 'Hello Interview splits it into segments, encodes the pieces in parallel on many workers, then stitches the results. ByteByteGo cuts at points where each piece plays on its own. The simulator treats a job as one unit.',
      },
      whatIf: {
        label: 'What if each upload made only one version?',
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
        say: 'With one version per upload, storage writes fell to {outputRate} a second. Fewer versions means less storage, but viewers on slow connections get only one quality.',
      },
    },
    {
      id: 'burst',
      name: 'An upload burst',
      banner:
        'Uploads arrive in waves. The queue absorbs a wave, and the farm works through it. If uploads come in faster than the farm finishes them, the line grows until you add more encoders.',
      setup: withBurst,
      predict: {
        ask: 'Uploads jump to 10 a second, faster than the farm can finish them. We add more encoders. What does the waiting line do?',
        choices: [
          'It never builds up at all',
          'It grows at first, then the new encoders empty it',
          'It keeps growing anyway',
        ],
        answer: 1,
      },
      act: {
        label: 'Add more encoders to the farm',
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
      why: 'The waiting line peaked at {queuePeak} jobs. With more encoders it fell to {queueNow}, and {failing} of requests failed.',
      interviewers: {
        ask: 'How do you know when to add more encoders?',
        hint: 'Hello Interview scales workers with the length of the job queue. ByteByteGo uses queues so each stage runs on its own without waiting for the one before.',
      },
      whatIf: {
        label: 'What if the encode farm stalls for a while?',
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
        say: 'With the farm stalled, uploads were still accepted and the line grew to {queueNow}. Videos stay unwatchable until encoding resumes. Viewers of existing videos saw {failing} failing.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        'Views go through a CDN and only the misses reach the video servers and storage. Uploads go through a queue to an encode farm, on a path of their own. Give it a few seconds to settle.',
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
      why: 'Final numbers: the CDN answers {cdnHit} of views, so {originArr} requests a second reach the video servers. {queueNow} jobs wait to be encoded and {failing} of requests fail.',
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
