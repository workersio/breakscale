# Breakscale verification map

This directory is the maintained source for verifying the user-facing behavior of Breakscale. Read the index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch with `.claude/skills/verify/bin/breakscale-ctl launch`; it prints the instance URL (a free port on `127.0.0.1`).
- Run `breakscale-ctl doctor` and require every check to pass. Never drive an instance this run did not start.
- The app keeps its session in the browser, so each journey runs in a fresh browser context: empty storage, first-visit tour marked done (`localStorage['breakscale.tour.v1'] = '1'`), every off-origin request (stars, analytics) aborted.
- Viewport 1440x900, light theme, headless. A hidden tab suspends `requestAnimationFrame` and every number reads zero, so check `document.visibilityState === 'visible'`.
- No env vars, seed data or auth. The default boot is the `single-server` example.

## Driving conventions

- Prefer ARIA roles and accessible names. The only CSS hooks are `.cv-surface` (canvas), `.cv-ledger` (component and connection counts) and `.cv-ledger-time` (simulation clock).
- Deep link `/?preset=<id>&paused=1&warmup=<ms>&theme=light|dark` loads an example, advances the seeded engine exactly `warmup` simulated milliseconds, and stays paused.
- Run journeys through `breakscale-ctl drive <feature>`. Ad hoc frames: `breakscale-ctl screenshot "<path>"`.
- Palette rows are buttons inside the navigation named `Components and examples`. Scope to it: `Cache` also matches a node on the canvas.
- Wait on simulated time (`.cv-ledger-time`), not wall-clock sleeps.

## Proof and skip reporting

- Capture the user action and the resulting state: a before and an after screenshot, plus the numbers read from the app.
- Every journey writes `.verify-artifacts/<date>-<feature>/result.json` with all checks and measured values.
- Numbers are quoted from `result.json` or the app's own readouts, never estimated.
- Report an unreachable path with the command attempted and the unmet precondition. Do not report a skipped entry point as verified through a different one.
- Cleanup removes the server and its log, never the evidence.

## Features

- [Build a topology](./build-topology.md) covers adding a component from the palette, the ledger count, and undo.
- [Run a simulation](./run-simulation.md) covers Play, simulated time, p50/p95/p99, throughput and the request trace.
- [Seed determinism](./seed-determinism.md) covers byte-identical readings for the same preset and warmup, with a control that must differ.
- [Share and export](./share-export.md) covers Copy link, fragment-only reopen, and Save to a file.
