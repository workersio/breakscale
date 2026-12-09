import type { Topology } from '../../sim/types';
import {
  GUEST_B,
  startDesign,
  withReadCopies,
  withSecondGuest,
} from './hotelReservation.designs';

/* ------------------------------------------------------------------ *
 * "Everyone sees the latest": two guests share one record.
 *
 * Built from the hotel lesson's room race, not copied: the same primary with
 * read copies a moment behind, the same second guest. This lesson only starts
 * one step earlier, before the copies exist, so the first thing the student
 * sees is a design that is right.
 * ------------------------------------------------------------------ */

export { GUEST_B };

/** Requests a second from each guest: enough that a lagging copy is caught within a few seconds. */
export const GUEST_RPS = 60;

/** Two guests and one database that holds the record: every read is the latest. */
export function startTwoGuests(): Topology {
  const t = startDesign();
  return withSecondGuest({
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === 'client'
        ? { ...n, label: 'Guest A', config: { ...n.config, rps: GUEST_RPS } }
        : n.id === 'db'
          ? { ...n, label: 'Room record' }
          : n,
    ),
  });
}

/** Step 2's button: the same database becomes a primary with read copies, behind by a moment. */
export function withCopies(t: Topology): Topology {
  const copies = withReadCopies(t);
  return {
    ...copies,
    nodes: copies.nodes.map((n) =>
      n.id === 'db' ? { ...n, label: 'Room record and copies' } : n,
    ),
  };
}
