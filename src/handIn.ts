import type { Challenge } from './sim/challenge';
import { challengeById } from './sim/challenges';
import { startDesign } from './sim/judge';
import type { SimEdge, Topology } from './sim/types';
import { conform } from './challengeWorkspace';
import { CHALLENGE_PARAM } from './urlRoute';

/* ------------------------------------------------------------------ *
 * Handing in a brief.
 *
 * A hand-in link is an ordinary design link with three more query
 * parameters: the brief, the brief's version, and which node in the design
 * is which of the brief's own components. Opening one puts the brief back
 * on screen with the design on its canvas, and the check runs on the
 * machine that opened it. Nothing about the verdict travels, so a link
 * cannot claim a pass the design does not earn.
 *
 * The third parameter is there because the design link does not carry node
 * ids (share/wire.ts mints new ones on the way in), and the check needs the
 * brief's own: the slot budget, the structure rules, the brief's faults and
 * goals with a route all find the brief's components by id. Without them a
 * real fix opens over budget and a shortcut opens unchallenged. Node order
 * does survive the link, since edges name nodes by index, so the map is,
 * for each of the brief's starting components in order, the index of the
 * node that is it, or `x` where the design no longer has it.
 *
 * Everything here came from someone else's URL. The map is checked before
 * it is used: it has one entry per component, every index names a node of
 * the component's kind, and no node is named twice. A map that fails opens
 * nothing as a hand-in.
 * ------------------------------------------------------------------ */

export const VERSION_PARAM = 'v';
export const IDS_PARAM = 'ids';

/** A component the handed-in design no longer has. */
const GONE = 'x';

/** What a hand-in link says, before any of it is checked against a brief. */
export interface HandInLink {
  challengeId: string;
  version: number;
  /** Per starting component, in order: its index in the design, or null. */
  ids: readonly (number | null)[];
}

/** `ids` for a design: each starting component's index in it, or `x`. */
export function handInIds(challenge: Challenge, design: Topology): string {
  return startDesign(challenge)
    .nodes.map((s) => {
      const at = design.nodes.findIndex((n) => n.id === s.id && n.kind === s.kind);
      return at >= 0 ? String(at) : GONE;
    })
    .join('.');
}

/**
 * A design link turned into a hand-in link for `design`, which has to be
 * the design the link carries, in the same node order. Everything already
 * on the link stays.
 */
export function handInHref(
  link: string,
  challenge: Challenge,
  design: Topology,
): string {
  const url = new URL(link);
  url.searchParams.set(CHALLENGE_PARAM, challenge.id);
  url.searchParams.set(VERSION_PARAM, String(challenge.version));
  url.searchParams.set(IDS_PARAM, handInIds(challenge, design));
  return url.toString();
}

const WHOLE = /^(0|[1-9]\d{0,5})$/;

/**
 * The hand-in a query names, or null when it does not name one. Only the
 * shape is read here; whether it fits the brief and the design is
 * `restoreHandIn`'s question. A query with some of the three parameters and
 * not all of them is not a hand-in.
 */
export function readHandIn(search: string): HandInLink | null {
  let q: URLSearchParams;
  try {
    q = new URLSearchParams(search);
  } catch {
    return null;
  }
  const challengeId = q.get(CHALLENGE_PARAM)?.trim();
  const v = q.get(VERSION_PARAM);
  const raw = q.get(IDS_PARAM);
  if (!challengeId || v === null || raw === null) return null;
  const version = WHOLE.test(v) ? Number(v) : Number.NaN;
  const ids =
    raw === ''
      ? []
      : raw
          .split('.')
          .map((s) => (WHOLE.test(s) ? Number(s) : s === GONE ? null : Number.NaN));
  return { challengeId, version, ids };
}

export type HandInOpened =
  | { ok: true; challenge: Challenge; topology: Topology }
  /** The link names no brief this build has. */
  | { ok: false; reason: 'unknown' }
  /** Handed in for another version of the brief, so its verdict is not this one's. */
  | { ok: false; reason: 'changed'; challenge: Challenge }
  /** The map does not fit the brief or the design. */
  | { ok: false; reason: 'unreadable'; challenge: Challenge };

/**
 * The handed-in design as the brief would hold it: the brief's own ids back
 * on its components, edge ids minted the way the editor mints them, the
 * brief's faults scheduled so the live run plays them, and the fields the
 * brief holds written in, as a brief's canvas always has them. Any fault
 * schedule or seed the link carried is dropped: the check runs the brief's.
 */
export function restoreHandIn(link: HandInLink, design: Topology): HandInOpened {
  const challenge = challengeById(link.challengeId);
  if (!challenge) return { ok: false, reason: 'unknown' };
  const unreadable = { ok: false, reason: 'unreadable', challenge } as const;
  if (!Number.isInteger(link.version)) return unreadable;
  if (link.version !== challenge.version)
    return { ok: false, reason: 'changed', challenge };

  const start = startDesign(challenge).nodes;
  if (link.ids.length !== start.length) return unreadable;
  const named = new Map<number, string>();
  for (let k = 0; k < start.length; k++) {
    const at = link.ids[k];
    if (at === null) continue;
    if (at === undefined || !Number.isInteger(at)) return unreadable;
    const node = design.nodes[at];
    if (!node || node.kind !== start[k]!.kind || named.has(at)) return unreadable;
    named.set(at, start[k]!.id);
  }

  // The brief's ids go back where the map says. Any other node keeps the id
  // the link gave it unless that is now taken, by a brief id or a repeat.
  const taken = new Set(named.values());
  const counters = new Map<string, number>();
  const ids = design.nodes.map((n, i) => {
    const brief = named.get(i);
    if (brief !== undefined) return brief;
    let id = n.id;
    while (taken.has(id)) {
      const next = (counters.get(n.kind) ?? 0) + 1;
      counters.set(n.kind, next);
      id = `${n.kind}-${next}`;
    }
    taken.add(id);
    return id;
  });
  const idOf = new Map(design.nodes.map((n, i) => [n.id, ids[i]!]));

  const pairs = new Map<string, number>();
  const edges: SimEdge[] = design.edges.map((e) => {
    const from = idOf.get(e.from) ?? e.from;
    const to = idOf.get(e.to) ?? e.to;
    const pair = `${from}->${to}`;
    const seen = pairs.get(pair) ?? 0;
    pairs.set(pair, seen + 1);
    return { ...e, id: seen === 0 ? pair : `${pair}~${seen + 1}`, from, to };
  });

  const faults = challenge.faults ? structuredClone([...challenge.faults]) : [];
  const topology = conform(challenge, {
    nodes: design.nodes.map((n, i) => ({ ...n, id: ids[i]! })),
    edges,
    ...(design.annotations && design.annotations.length > 0
      ? { annotations: design.annotations }
      : {}),
    ...(faults.length > 0 ? { faults } : {}),
  });
  return { ok: true, challenge, topology };
}

/** `href` without the hand-in's three parameters. */
export function withoutHandIn(href: string): string {
  const url = new URL(href);
  url.searchParams.delete(VERSION_PARAM);
  url.searchParams.delete(IDS_PARAM);
  return url.toString();
}
