# Build a topology

A student starts from an example and adds components from the palette; the canvas shows the new box, the ledger recounts, and Undo takes it back.

## Sub-features

- `build-add` adds a component with one click on its palette row.
- `build-ledger` recounts components and connections in the on-canvas ledger.
- `build-undo` removes the added component with Undo.

## How to get to it (user POV)

- Click a row in the `Components` palette (navigation `Components and examples`).
- Drag a row onto the canvas (pointer events; not driven by the helper, see Gotchas).
- Search the palette with the searchbox `Search components`, then press Enter on a row.

## Driving it with breakscale-ctl

Preconditions:

- `doctor` passes.
- Boot `/?preset=single-server&paused=1`: ledger reads `3 components`, `2 connections`.

- **Baseline.** Load the page. Read the ledger. It contains `3 components`. Screenshot `1-before.png`.
- **Add.** Run `breakscale-ctl drive build-topology`. It clicks button `Cache` inside navigation `Components and examples`. The ledger reads `4 components` and `1 traffic, 1 compute, 2 data`, and exactly one canvas button named `Cache, ...` exists. Screenshot `2-after-add.png`.
- **Undo.** The drive clicks button `Undo`. The ledger returns to `3 components`.
- **Proof.** `.verify-artifacts/<date>-build-topology/result.json` lists the three ledger strings under `measured.ledger`; open both screenshots and confirm the new box is visible.

## Gotchas

- A new node is not connected. The connection count stays `2`; wiring is a separate gesture (drag between ports, or keyboard connect) and is not part of this journey.
- Scope palette clicks to the navigation. Outside it, `Cache` matches the node on the cache-aside example.
- `.click()` bypasses the canvas pointer layer. For canvas gestures write real `PointerEvent` sequences (AGENTS.md, Canvas section); this journey only covers the palette path.
- The simulation is paused, so the clock stays `0.0s` and node readouts are empty until Play.
