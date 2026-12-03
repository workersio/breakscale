import type { SimNode, Topology } from '../../sim/types';

/* ------------------------------------------------------------------ *
 * Place a design left to right by how far each part is from a client.
 *
 * A question builds its design a piece at a time, so positions are worked
 * out from the wiring instead of written by hand for every step. A part sits
 * in the column of its longest path from a source, and parts that share a
 * column stack, centred on the tallest one.
 * ------------------------------------------------------------------ */

const COL0 = 40;
const COL_PITCH = 250;
const ROW0 = 60;
const ROW_PITCH = 130;

/** The design with every part given a position. Pure; the input is not changed. */
export function layoutTopology(t: Topology): Topology {
  const ids = new Set(t.nodes.map((n) => n.id));
  const edges = t.edges.filter((e) => !e.control && ids.has(e.from) && ids.has(e.to));
  const depth = new Map<string, number>();
  for (const n of t.nodes) depth.set(n.id, 0);
  // Relax once per part: enough for any acyclic design, and a loop just stops.
  for (let i = 0; i < t.nodes.length; i++) {
    let moved = false;
    for (const e of edges) {
      const want = (depth.get(e.from) ?? 0) + 1;
      if (want > (depth.get(e.to) ?? 0) && want <= t.nodes.length) {
        depth.set(e.to, want);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const columns = new Map<number, SimNode[]>();
  for (const n of t.nodes) {
    const d = depth.get(n.id) ?? 0;
    const col = columns.get(d);
    if (col) col.push(n);
    else columns.set(d, [n]);
  }
  let tallest = 1;
  for (const col of columns.values()) tallest = Math.max(tallest, col.length);
  const at = new Map<string, { x: number; y: number }>();
  for (const [d, col] of columns) {
    const lift = ((tallest - col.length) * ROW_PITCH) / 2;
    col.forEach((n, i) =>
      at.set(n.id, { x: COL0 + d * COL_PITCH, y: ROW0 + lift + i * ROW_PITCH }),
    );
  }
  return {
    ...t,
    nodes: t.nodes.map((n) => ({ ...n, ...(at.get(n.id) ?? { x: n.x, y: n.y }) })),
  };
}
