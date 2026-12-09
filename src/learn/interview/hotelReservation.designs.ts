import { defaultConfig } from '../../sim/presets';
import type {
  FaultEvent,
  NodeConfig,
  NodeKind,
  SimEdge,
  SimNode,
  Topology,
} from '../../sim/types';
import { layoutTopology } from './layout';

/* ------------------------------------------------------------------ *
 * The hotel reservation system, one design per step, each built from the one
 * before. Ids are fixed so a part keeps its identity as the design grows.
 *
 * The arithmetic, so the lesson is not an accident:
 *   site:  64 slots / 8 ms         far more than it is asked for
 *   db:    12 slots / 30 ms        about 400 a second of plain work, but
 *          every booking (a write) waits `LOCK_MS` for each other booking
 *          already in flight, so under a rush the bookings queue behind
 *          each other while the rest of the system idles.
 *   a timeout cancels nothing in the engine: a booking the guest's app gave
 *   up on still happens at the database, which is how a retry books twice.
 * ------------------------------------------------------------------ */

function node(
  id: string,
  kind: NodeKind,
  label: string,
  overrides: Partial<NodeConfig> = {},
): SimNode {
  return {
    id,
    kind,
    label,
    x: 0,
    y: 0,
    config: { ...defaultConfig(kind), ...overrides },
  };
}

function edge(from: string, to: string): SimEdge {
  return { id: `${from}->${to}`, from, to, weight: 1 };
}

function configOf(t: Topology, id: string, patch: Partial<NodeConfig>): Topology {
  return {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === id ? { ...n, config: { ...n.config, ...patch } } : n,
    ),
  };
}

/** Guests on a quiet day, then in a rush. */
export const QUIET_RPS = 40;
export const RUSH_RPS = 220;
export const LOCK_MS = 8;
/** Guests who only look at what is free, and how unevenly they look. */
export const BROWSE_RPS = 200;
export const HOT_ROOMS = 1.3;
/** The busy afternoon of step 3: more bookings, and an app that gives up early. */
export const BUSY_RPS = 150;

const GUESTS: Partial<NodeConfig> = {
  rps: QUIET_RPS,
  traffic: 'steady',
};
const SITE: Partial<NodeConfig> = {
  capacity: 64,
  serviceMs: 8,
  serviceCv: 0.3,
  queueLimit: 128,
};
const BOOKINGS: Partial<NodeConfig> = {
  capacity: 12,
  serviceMs: 30,
  serviceCv: 0.5,
  queueLimit: 48,
  readFraction: 0.4,
  lockMs: LOCK_MS,
  chargeable: 1,
};
const SEARCH_CACHE: Partial<NodeConfig> = {
  capacity: 64,
  serviceMs: 2,
  serviceCv: 0.4,
  queueLimit: 512,
  cacheKeys: 24,
  cacheTtlMs: 30_000,
};

/** The deadline step 3 sets, and the retries it allows. */
export const DEADLINE_MS = 200;
export const TRIES = 2;

/** The save step: lighter load, and the database restarting. */
export const SAVE_RPS = 60;
export const FLUSH_EVERY_MS = 2000;
export const BOOKINGS_RESTARTS_MS: readonly number[] = Array.from(
  { length: 100 },
  (_, i) => 2500 + i * 6000,
);
export const BOOKINGS_DOWN_MS = 1000;

function bookingsRestarts(): FaultEvent[] {
  return BOOKINGS_RESTARTS_MS.map((atMs) => ({
    atMs,
    action: 'inject',
    nodeId: 'db',
    kind: 'restart',
    opts: { downMs: BOOKINGS_DOWN_MS },
  }));
}

/** The design before any step: guests, the booking site, and the bookings database. */
export function startDesign(): Topology {
  return layoutTopology({
    nodes: [
      node('client', 'client', 'Guests', GUESTS),
      node('site', 'service', 'Booking site', SITE),
      node('db', 'db', 'Bookings database', BOOKINGS),
    ],
    edges: [edge('client', 'site'), edge('site', 'db')],
  });
}

/** Step 1's what-if: more copies of the booking site. */
export const MORE_SITES = 4;

/** Step 2: guests who only look at what is free arrive too, through the same site. */
export function withBrowsers(t: Topology): Topology {
  return layoutTopology({
    ...t,
    nodes: [
      ...t.nodes.map((n) =>
        n.id === 'client' ? { ...n, config: { ...n.config, rps: QUIET_RPS } } : n,
      ),
      node('browsers', 'client', 'Guests looking', {
        rps: BROWSE_RPS,
        traffic: 'steady',
        keySkew: HOT_ROOMS,
      }),
    ],
    edges: [...t.edges, edge('browsers', 'site')],
  });
}

/** Step 2: a cache between the guests who look and the site. */
export function withRoomCache(t: Topology): Topology {
  return layoutTopology({
    ...t,
    nodes: [...t.nodes, node('cache', 'cache', 'Room cache', SEARCH_CACHE)],
    edges: [
      ...t.edges.filter((e) => e.id !== 'browsers->site'),
      edge('browsers', 'cache'),
      edge('cache', 'site'),
    ],
  });
}

/** Step 3: a busy afternoon, and a guest's app that gives up after a short wait. */
export function withShortPatience(t: Topology): Topology {
  return configOf(t, 'client', {
    rps: BUSY_RPS,
    timeoutMs: DEADLINE_MS,
    retries: 0,
  });
}

/** Step 5: a calmer load, and the database restarting every few seconds, answering before it saves. */
export function withAnswerFirstDb(t: Topology): Topology {
  const restarts = bookingsRestarts();
  const next = configOf(
    configOf(t, 'client', { rps: SAVE_RPS, timeoutMs: 2000, retries: 0 }),
    'db',
    { flushEveryMs: FLUSH_EVERY_MS },
  );
  return { ...next, faults: restarts };
}

/** The last step: the database saves before it says yes, so a restart loses nothing. */
export function withDurableDb(t: Topology): Topology {
  return {
    ...configOf(t, 'db', { flushEveryMs: 0 }),
    faults: t.faults?.slice(0, 1),
  };
}

/**
 * The room race: lookups are served by read copies of the bookings database,
 * a little behind it. Guest A books, then Guest B looks.
 */
export const COPIES = 3;
export const COPY_LAG_MS = 200;
export const GUEST_B = 'guest-b';

/** Step 6: the bookings database becomes a primary and read copies, behind by a moment. */
export function withReadCopies(t: Topology): Topology {
  const { faults: _restarts, ...calm } = t;
  return layoutTopology({
    ...calm,
    nodes: t.nodes.map((n) =>
      n.id === 'client'
        ? { ...n, label: 'Guest A' }
        : n.id === 'db'
          ? {
              ...n,
              kind: 'replica' as const,
              label: 'Bookings and copies',
              config: {
                ...n.config,
                replicaCount: COPIES,
                replicationLagMs: COPY_LAG_MS,
              },
            }
          : n,
    ),
  });
}

/** Step 6's button: a second guest, looking at the same rooms through the same site. */
export function withSecondGuest(t: Topology): Topology {
  const a = t.nodes.find((n) => n.id === 'client');
  if (!a) return t;
  return layoutTopology({
    ...t,
    nodes: [...t.nodes, { ...a, id: GUEST_B, label: 'Guest B' }],
    edges: [...t.edges, edge(GUEST_B, 'site')],
  });
}

/** The last step goes back to one database and one guest, restarting as it did before the race. */
export function withoutRace(t: Topology): Topology {
  const plain = defaultConfig('db');
  return layoutTopology({
    ...t,
    faults: bookingsRestarts(),
    nodes: t.nodes
      .filter((n) => n.id !== GUEST_B)
      .map((n) =>
        n.id === 'client'
          ? { ...n, label: 'Guests' }
          : n.id === 'db'
            ? {
                ...n,
                kind: 'db' as const,
                label: 'Bookings database',
                config: {
                  ...n.config,
                  replicaCount: plain.replicaCount,
                  replicationLagMs: plain.replicationLagMs,
                },
              }
            : n,
      ),
    edges: t.edges.filter((e) => e.from !== GUEST_B),
  });
}
