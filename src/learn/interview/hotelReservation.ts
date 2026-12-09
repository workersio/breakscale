import type { Question, Ref } from './types';
import {
  MORE_SITES,
  RUSH_RPS,
  TRIES,
  startDesign,
  withAnswerFirstDb,
  withBrowsers,
  withDurableDb,
  withReadCopies,
  withRoomCache,
  withSecondGuest,
  withShortPatience,
  withoutRace,
} from './hotelReservation.designs';

/* ------------------------------------------------------------------ *
 * "Design a hotel reservation system", the question and six steps.
 *
 * Every claim below is checked against the engine in hotelReservation.test.ts,
 * at several seeds. Copy never states a result: each `{name}` hole is a
 * reading taken when the step ticks.
 *
 * What the engine can and cannot say about "double booking": it counts one
 * request that was done more than once (a retry after a timeout), and it
 * shows bookings waiting in line at a database. It has no room counts, so it
 * never shows two different guests getting the last room. The wrap-up says so.
 * ------------------------------------------------------------------ */

const BYTEBYTEGO_HOTEL: Ref = {
  text: 'ByteByteGo: Hotel Reservation System',
  href: 'https://bytebytego.com/courses/system-design-interview/hotel-reservation-system',
};
const HELLO_TICKETMASTER: Ref = {
  text: 'Hello Interview: Ticketmaster breakdown',
  href: 'https://www.hellointerview.com/learn/system-design/problem-breakdowns/ticketmaster',
};
const STRIPE_IDEMPOTENCY: Ref = {
  text: 'Stripe: Designing robust and predictable APIs with idempotency',
  href: 'https://stripe.com/blog/idempotency',
};
const STRIPE_REFERENCE: Ref = {
  text: 'Stripe API reference: Idempotent requests',
  href: 'https://docs.stripe.com/api/idempotent_requests',
};
const PRIMER: Ref = {
  text: 'System Design Primer',
  href: 'https://github.com/donnemartin/system-design-primer',
};

export const HOTEL_RESERVATION: Question = {
  id: 'hotel-reservation',
  name: 'Design a hotel reservation system',
  twiceLabel: 'Booked twice',
  blurb:
    'Booking a room is a write that must happen once. Watch the line, the repeat and the lost confirmation.',
  intro: {
    title: 'The question',
    headline: 'About 3 bookings a second, far more in a rush',
    does: [
      'Guests look at hotels and rooms.',
      'A guest books a room, and can cancel.',
      'The same room must not be sold twice by mistake.',
    ],
    how: {
      by: { text: 'Hello Interview', href: HELLO_TICKETMASTER.href },
      lines: [
        'Booking favors consistency: no double booking. Looking at rooms favors availability: it should always answer.',
        'ByteByteGo adds that a rush at a peak event means high concurrency, while a few seconds to finish a booking is fine.',
        'Searching must feel quick, under half a second in Hello Interview. Booking can take a little longer.',
      ],
    },
    quoted: [
      {
        by: 'ByteByteGo assumes',
        say: '5,000 hotels and 1 million rooms, which comes to about 3 reservations a second.',
        ref: BYTEBYTEGO_HOTEL,
      },
      {
        by: 'Hello Interview assumes',
        say: '10 million users chasing one event, with about 100 reads for every write.',
        ref: HELLO_TICKETMASTER,
      },
    ],
    method:
      'Divide a day of bookings by 86,400 seconds. Hotels are steady, a hot event is a rush. Say which.',
    framing: {
      say: 'This path is about correctness: waiting in line, repeats, and promises that must hold.',
      ref: BYTEBYTEGO_HOTEL,
    },
  },
  start: startDesign,
  steps: [
    {
      id: 'rush',
      name: 'The rush',
      banner:
        'Guests book rooms. Each booking is a write to the database. Run a big rush and watch where the line forms.',
      predict: {
        ask: 'Many guests book at once. What gets slow?',
        choices: ['The website', 'Writes at the database', 'Nothing'],
        answer: 1,
      },
      act: {
        label: 'Open the doors',
        change: { kind: 'config', node: 'client', patch: { rps: RUSH_RPS } },
      },
      watch: [
        {
          when: [
            { probe: { of: 'busy', node: 'db' }, atLeast: 0.9 },
            { probe: { of: 'failing' }, atLeast: 0.1 },
          ],
          holdMs: 1500,
        },
      ],
      figs: [
        { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
        { probe: { of: 'waiting', node: 'db' }, label: 'bookings waiting in line' },
        { probe: { of: 'failing' }, label: 'guests failing' },
      ],
      facts: {
        dbBusy: { probe: { of: 'busy', node: 'db' }, as: 'pct', peak: true },
        waiting: { probe: { of: 'waiting', node: 'db' }, as: 'count', peak: true },
        failing: { probe: { of: 'failing' }, as: 'pct', peak: true },
      },
      why: 'At the peak the database was {dbBusy} busy and {waiting} bookings waited in line. At worst {failing} of guests failed.',
      interviewers: {
        ask: 'How many bookings a second do you really expect?',
        hint: 'Work from rooms, stay length and the share of viewers who book. Say your assumption.',
      },
      whatIf: {
        label: 'Add more servers',
        node: 'site',
        patch: { instances: MORE_SITES },
        ring: 'db',
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'site', field: 'instances' },
                atLeast: MORE_SITES,
              },
              { probe: { of: 'failing' }, atLeast: 0.1 },
            ],
            holdMs: 2500,
          },
        ],
        figs: [
          { probe: { of: 'busy', node: 'db' }, label: 'database busy' },
          { probe: { of: 'failing' }, label: 'guests failing' },
        ],
        facts: { failing: { probe: { of: 'failing' }, as: 'pct' } },
        say: '{failing} still failed. Servers were not the limit, the line at the database is.',
      },
    },
    {
      id: 'cache',
      name: 'Room cache',
      banner:
        'Many guests only look for each one who books. A cache remembers answers, so the database is left free for bookings.',
      setup: withBrowsers,
      predict: {
        ask: 'Most guests only look. What does a cache do to the database?',
        choices: ['Nothing changes', 'It gets much less busy', 'It gets worse'],
        answer: 1,
      },
      act: {
        label: 'Add a room cache',
        change: { kind: 'build', build: withRoomCache },
      },
      watch: [
        {
          when: [
            { probe: { of: 'hits', node: 'cache' }, atLeast: 0.6 },
            { probe: { of: 'failing' }, below: 0.02 },
          ],
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'hits', node: 'cache' }, label: 'looks the cache answered' },
        { probe: { of: 'arriving', node: 'db' }, label: 'reaching the database' },
        { probe: { of: 'failing' }, label: 'guests failing' },
      ],
      facts: {
        hit: { probe: { of: 'hits', node: 'cache' }, as: 'pct' },
        dbNow: { probe: { of: 'arriving', node: 'db' }, as: 'rate' },
        dbBefore: {
          probe: { of: 'arriving', node: 'db' },
          as: 'rate',
          before: true,
        },
      },
      why: 'The cache answered {hit} of looks. The database now sees {dbNow} a second, down from {dbBefore}.',
      interviewers: {
        ask: 'Can you trust the cache when you book?',
        hint: 'A cached answer can be old. The database makes the final check.',
      },
      whatIf: {
        label: 'Empty the cache',
        node: 'cache',
        ring: 'db',
        fault: 'restart',
        opts: { downMs: 2000 },
        watch: [
          {
            when: [
              { probe: { of: 'fault', node: 'cache', kind: 'restart' }, atLeast: 1 },
            ],
          },
          {
            when: [
              { probe: { of: 'fault', node: 'cache', kind: 'restart' }, below: 1 },
              { probe: { of: 'hits', node: 'cache' }, atLeast: 0.6 },
              { probe: { of: 'failing' }, below: 0.02 },
            ],
            holdMs: 1000,
          },
        ],
        figs: [
          { probe: { of: 'arriving', node: 'db' }, label: 'reaching the database' },
          { probe: { of: 'hits', node: 'cache' }, label: 'looks the cache answered' },
          { probe: { of: 'failing' }, label: 'guests failing' },
        ],
        facts: {
          dbPeak: { probe: { of: 'arriving', node: 'db' }, as: 'rate', peak: true },
        },
        say: 'The cache came back empty, so at worst {dbPeak} a second reached the database until it refilled.',
      },
    },
    {
      id: 'retry',
      name: 'Try again',
      banner:
        "A timeout does not cancel the booking. If the guest's app tries again, the room can be booked twice.",
      setup: withShortPatience,
      predict: {
        ask: 'The app retries after a timeout. Does anyone book twice?',
        choices: [
          'No, a timeout means it failed',
          'Yes, some guests',
          'Only if the database crashes',
        ],
        answer: 1,
      },
      act: {
        label: `Retry up to ${TRIES} more times`,
        change: { kind: 'config', node: 'client', patch: { retries: TRIES } },
      },
      watch: [
        {
          when: [
            {
              probe: { of: 'setting', node: 'client', field: 'retries' },
              atLeast: TRIES,
            },
            { probe: { of: 'doubleCharges' }, atLeast: 50 },
          ],
          holdMs: 1500,
        },
      ],
      figs: [
        { probe: { of: 'doubleCharges' }, label: 'recent bookings made twice' },
        { probe: { of: 'failing' }, label: 'guests failing' },
        { probe: { of: 'p99' }, label: 'slowest bookings (99 in 100)' },
      ],
      facts: {
        doubleBooked: { probe: { of: 'doubleCharges' }, as: 'count' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: '{doubleBooked} recent bookings were made twice, and retries added load, leaving {failing} failing.',
      interviewers: {
        ask: 'What if the guest double-clicks Book?',
        hint: 'Disabling the button helps, but can be bypassed. Make the server safe.',
      },
      whatIf: {
        label: 'Stop retrying',
        node: 'client',
        patch: { retries: 0 },
        ring: 'db',
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'client', field: 'retries' },
                below: 1,
              },
              { probe: { of: 'doubleCharges' }, below: 1 },
            ],
            holdMs: 1000,
          },
        ],
        figs: [
          { probe: { of: 'doubleCharges' }, label: 'recent bookings made twice' },
          { probe: { of: 'failing' }, label: 'guests failing' },
        ],
        facts: {
          doubleBooked: { probe: { of: 'doubleCharges' }, as: 'count' },
          failing: { probe: { of: 'failing' }, as: 'pct' },
        },
        say: '{doubleBooked} booked twice, but {failing} still failed. No retries means no repeats, only errors.',
      },
    },
    {
      id: 'ids',
      name: 'Reservation ID',
      banner:
        'Make one reservation ID per booking and send it on every retry. A repeat gets the saved answer, not a second booking.',
      predict: {
        ask: 'IDs on, retries kept. What happens to double bookings?',
        choices: ['They fall, not to zero', 'They go to zero', 'They get worse'],
        answer: 1,
      },
      act: {
        label: 'Turn IDs on at the database',
        change: { kind: 'config', node: 'db', patch: { idempotencyKeys: 1 } },
      },
      watch: [
        {
          when: [
            {
              probe: { of: 'setting', node: 'db', field: 'idempotencyKeys' },
              atLeast: 1,
            },
            { probe: { of: 'doubleCharges' }, below: 1 },
          ],
          holdMs: 1000,
        },
      ],
      figs: [
        { probe: { of: 'doubleCharges' }, label: 'recent bookings made twice' },
        { probe: { of: 'failing' }, label: 'guests failing' },
      ],
      facts: {
        doubleBooked: { probe: { of: 'doubleCharges' }, as: 'count' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
      },
      why: '{doubleBooked} booked twice, while {failing} still failed. An ID fixes repeats, not slowness.',
      interviewers: {
        ask: 'Where does the ID come from, and how long is it kept?',
        hint: 'The booking page makes it before the first try. The server stores it with the first result.',
      },
      whatIf: {
        label: 'Database ignores IDs',
        node: 'db',
        patch: { idempotencyKeys: 0 },
        watch: [
          {
            when: [
              {
                probe: { of: 'setting', node: 'db', field: 'idempotencyKeys' },
                below: 1,
              },
              { probe: { of: 'doubleCharges' }, atLeast: 50 },
            ],
            holdMs: 1000,
          },
        ],
        figs: [
          { probe: { of: 'doubleCharges' }, label: 'recent bookings made twice' },
          { probe: { of: 'failing' }, label: 'guests failing' },
        ],
        facts: { doubleBooked: { probe: { of: 'doubleCharges' }, as: 'count' } },
        say: 'Without IDs, {doubleBooked} double bookings came back.',
      },
    },
    {
      id: 'save',
      name: 'Save first',
      banner:
        'A confirmation is a promise. If the database restarts before saving, a guest can hold a booking that no longer exists.',
      predict: {
        ask: 'The database restarts. Are confirmed bookings lost?',
        choices: ['Never', 'Only if it confirms before saving', 'Always'],
        answer: 1,
      },
      act: {
        label: 'Answer first, save later',
        change: { kind: 'build', build: withAnswerFirstDb },
      },
      watch: [
        {
          when: [{ probe: { of: 'fault', node: 'db', kind: 'restart' }, atLeast: 1 }],
        },
        {
          when: [
            { probe: { of: 'fault', node: 'db', kind: 'restart' }, below: 1 },
            { probe: { of: 'lostInLastCrash', node: 'db' }, atLeast: 1 },
          ],
        },
      ],
      figs: [
        {
          probe: { of: 'lostInLastCrash', node: 'db' },
          label: 'confirmed bookings lost',
        },
        { probe: { of: 'failing' }, label: 'guests failing' },
        {
          probe: { of: 'fault', node: 'db', kind: 'restart' },
          label: 'database restarting',
        },
      ],
      facts: {
        lost: { probe: { of: 'lostInLastCrash', node: 'db' }, as: 'count' },
      },
      why: 'The restart lost {lost} bookings the guest had been told were confirmed. The database said saved before writing to disk.',
      interviewers: {
        ask: 'A payment went through but the save failed. What now?',
        hint: 'Compare both lists later and flag the gaps. That job is called reconciliation.',
      },
      whatIf: {
        label: 'Save before saying yes',
        node: 'db',
        patch: { flushEveryMs: 0 },
        watch: [
          {
            when: [{ probe: { of: 'fault', node: 'db', kind: 'restart' }, below: 1 }],
          },
          {
            when: [{ probe: { of: 'fault', node: 'db', kind: 'restart' }, atLeast: 1 }],
          },
          {
            when: [
              { probe: { of: 'fault', node: 'db', kind: 'restart' }, below: 1 },
              { probe: { of: 'lostInLastCrash', node: 'db' }, below: 1 },
            ],
          },
        ],
        figs: [
          {
            probe: { of: 'lostInLastCrash', node: 'db' },
            label: 'confirmed bookings lost',
          },
          {
            probe: { of: 'fault', node: 'db', kind: 'restart' },
            label: 'database restarting',
          },
        ],
        facts: {
          lost: { probe: { of: 'lostInLastCrash', node: 'db' }, as: 'count' },
        },
        say: 'Saving first, the next restart lost {lost} confirmed bookings.',
      },
    },
    {
      id: 'race',
      name: 'The room race',
      banner:
        'Lookups go to read copies, a moment behind the database. Guest A books a room, then Guest B looks.',
      setup: withReadCopies,
      predict: {
        ask: 'Guest A just booked it. What does Guest B see?',
        choices: ['Booked', 'Still free', 'An error'],
        answer: 1,
      },
      act: {
        label: 'Add Guest B',
        change: { kind: 'build', build: withSecondGuest },
      },
      watch: [
        {
          when: [{ probe: { of: 'oldReads' }, atLeast: 10 }],
          holdMs: 1500,
        },
      ],
      figs: [
        { probe: { of: 'oldReads' }, label: 'recent lookups that were out of date' },
      ],
      facts: {
        oldReads: { probe: { of: 'oldReads' }, as: 'count' },
      },
      why: '{oldReads} recent lookups showed an old answer after a newer booking was already confirmed. A read copy was behind.',
      interviewers: {
        ask: 'A guest booked a room, but a lookup still shows it free. Fix it?',
        hint: 'Send lookups of a just-booked room to the primary. It has every write, at the cost of more work.',
      },
      whatIf: {
        label: 'Read from the primary',
        node: 'db',
        patch: { freshReads: 1 },
        watch: [
          {
            when: [
              { probe: { of: 'setting', node: 'db', field: 'freshReads' }, atLeast: 1 },
              { probe: { of: 'oldReads' }, below: 1 },
            ],
            holdMs: 1000,
          },
        ],
        figs: [
          { probe: { of: 'oldReads' }, label: 'recent lookups that were out of date' },
        ],
        facts: { oldReads: { probe: { of: 'oldReads' }, as: 'count' } },
        say: '{oldReads} old lookups now. A room just booked is read from the primary, which has the latest booking.',
      },
    },
    {
      id: 'what-you-built',
      name: 'What you built',
      banner:
        "The guest's app retries with an ID, and the database saves before it says yes. It restarts as it runs.",
      setup: (t) => withDurableDb(withoutRace(t)),
      watch: [
        {
          when: [{ probe: { of: 'fault', node: 'db', kind: 'restart' }, atLeast: 1 }],
        },
        {
          when: [
            { probe: { of: 'fault', node: 'db', kind: 'restart' }, below: 1 },
            { probe: { of: 'goodput' }, atLeast: 60 },
          ],
          holdMs: 2000,
        },
      ],
      figs: [
        { probe: { of: 'goodput' }, label: 'requests finished a second' },
        { probe: { of: 'failing' }, label: 'guests failing' },
        { probe: { of: 'doubleCharges' }, label: 'recent bookings made twice' },
      ],
      facts: {
        goodputRps: { probe: { of: 'goodput' }, as: 'rate' },
        failing: { probe: { of: 'failing' }, as: 'pct' },
        doubleBooked: { probe: { of: 'doubleCharges' }, as: 'count' },
      },
      why: '{goodputRps} requests a second finish, {failing} of guests fail, {doubleBooked} booked twice. The database lost nothing in its restart.',
      wrapUp: {
        cannotShow: [
          {
            say: 'Two guests racing for the last room. The simulator follows requests, not rooms, so it has no room count and no sold out. It shows a line at the database, one request done twice and a lookup that is behind, never two guests getting the last room.',
            ref: HELLO_TICKETMASTER,
          },
          {
            say: 'Locking choices. Here a write waits for other writes as plain arithmetic. There is no row lock, no version number and no retry on a clash. ByteByteGo prefers a version number for its low booking rate.',
            ref: BYTEBYTEGO_HOTEL,
          },
          {
            say: 'A database rule that refuses a booking past the room count, and a hotel selling a few more rooms than it has on purpose. Both need room counts, which are not modelled.',
            ref: BYTEBYTEGO_HOTEL,
          },
          {
            say: 'A hold with a time limit. Hello Interview keeps a seat for ten minutes with a lock that expires. The simulator has no expiring lock, and a queue is not a hold.',
            ref: HELLO_TICKETMASTER,
          },
          {
            say: 'A cache holding an old room count. The cache here remembers answers, but the database decides which calls are looks and which are bookings, so it cannot mark a search as read only.',
            ref: PRIMER,
          },
          {
            say: 'Stripe says reusing a key with different details is an error, and keys are pruned after 24 hours. The simulator checks neither. Sharding by hotel, a search index and a waiting queue for a huge sale are not taught here.',
            ref: STRIPE_REFERENCE,
          },
        ],
        reading: [
          {
            ref: BYTEBYTEGO_HOTEL,
            note: 'Sizes, double booking, locking, and splitting data by hotel. A free page.',
          },
          {
            ref: HELLO_TICKETMASTER,
            note: 'The same last-seat problem, with a lock that expires. One author, free to read.',
          },
          {
            ref: STRIPE_IDEMPOTENCY,
            note: 'Why a retry with the same key is safe, and how to wait between retries.',
          },
          {
            ref: STRIPE_REFERENCE,
            note: 'The exact rules for keys, including how long they live.',
          },
          {
            ref: PRIMER,
            note: 'Cache patterns, sharding trade-offs and the steps of an interview.',
          },
        ],
      },
    },
  ],
};
