# Seed determinism

Same seed and topology must give byte-identical results. A deep link with `warmup` advances the seeded engine an exact number of simulated milliseconds, so two fresh pages must show identical readings.

## Sub-features

- `det-same-url` gives identical readings for the same preset and warmup in two fresh contexts.
- `det-control` gives different readings for a different warmup, so the comparison can fail.
- `det-clock` stops the clock at exactly the warmup mark.

## How to get to it (user POV)

- Open `/?preset=<id>&paused=1&warmup=<ms>`; there is no menu entry for it.
- Engine level: `src/sim/engine.test.ts`, describe `determinism`.

## Driving it with breakscale-ctl

Preconditions:

- `doctor` passes.
- Preset `cache-aside` exists (`src/sim/presets.ts`).

- **Two runs.** Run `breakscale-ctl drive seed-determinism`. It opens `/?preset=cache-aside&paused=1&warmup=10000` in two separate browser contexts, clicks `Show charts`, and reads the ledger clock, the `p50/p95/p99` list, the throughput list, and the ARIA snapshot of `main` (every node readout).
- **Compare.** The clock reads `10.0s` in both and the serialized readings are byte-identical.
- **Control.** A third context with `warmup=9000` must differ, otherwise equality proves nothing.
- **Engine.** For a `src/sim` change also run `bunx vitest run src/sim/engine.test.ts -t determinism --maxWorkers=2`.
- **Proof.** `result.json` has `measured.runA`, `runB` and `controlWarmup9s`; screenshots `run-a.png` and `run-b.png` look the same. A Mac run measured p99 88ms in both A and B at 10.0s.

## Gotchas

- `warmup` is capped at 60000 ms by `src/urlParams.ts`.
- Do not compare against a page that pressed Play: live frames are not step-aligned, only warmup is deterministic.
- If A and B differ, diff `measured.runA.mainAria` against `runB.mainAria` first; that names the node that diverged.
- Never edit `src/sim` to make a UI mismatch go away (AGENTS.md).
