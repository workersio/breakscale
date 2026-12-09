# Run a simulation

A student presses Play on the cache-aside example, lets traffic flow, and reads measured latency percentiles, throughput and a sample request trace from the charts strip.

## Sub-features

- `run-play` starts and pauses the simulation from the transport group.
- `run-clock` advances the simulated clock shown in the ledger.
- `run-percentiles` shows p50, p95 and p99 from measured request latencies.
- `run-throughput` shows offered, succeeded and lost requests per second.
- `run-trace` shows where one request spent its time.

## How to get to it (user POV)

- Button `Play` in the group `Simulation transport`, or press Space.
- Menu button `Menu`, menu item `Play`.
- Button `Show charts` (or press M) opens the strip with the percentiles.

## Driving it with breakscale-ctl

Preconditions:

- `doctor` passes.
- Boot `/?preset=cache-aside&paused=1`. The tab must be visible.

- **Open charts.** Click `Show charts`. Region `Latency over the last 60 seconds` appears.
- **Play.** Run `breakscale-ctl drive run-simulation`. It clicks `Play` and waits until `.cv-ledger-time` reads at least `8.0s` of simulated time, then clicks `Pause`.
- **Read numbers.** Within region `Latency over the last 60 seconds` the list items `p50`, `p95`, `p99` hold the values; the drive parses them to milliseconds and requires `p50 <= p95 <= p99` and `p99 > 0`. Region `Throughput over the last 60 seconds` lists `offered`, `succeeded`, `lost`.
- **Trace.** Region `Request trace` names each node on the path with its milliseconds.
- **Proof.** Screenshot `charts-after-8s.png` shows the clock at `8.0s` and the same p99 in the top bar; `main.aria.txt` is the ARIA snapshot; `result.json` holds `measured.latency`, `measured.throughput` and `measured.requestTrace`. A run on the Mac measured p50 9.9ms, p95 50ms, p99 82ms, offered 194, succeeded 193, lost 0.

## Gotchas

- Numbers differ a little between runs of the same wall time because Play advances in real frames. For exact repeatability use `seed-determinism`.
- A hidden tab freezes the clock at `0.0s`; the drive fails on `tab-visible-so-rAF-runs` rather than reporting zeros.
- The readout units change (`ms`, `s`); parse the unit, do not strip letters.
- The task card in the top right covers part of the canvas by default. It is not under test here.
