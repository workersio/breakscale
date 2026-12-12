---
name: verify
description: Prove a Breakscale change works with real evidence. Launches the Vite dev server headless on a free port, drives the web app with Playwright (palette, Play, charts, Share), and saves screenshots and measured numbers to .verify-artifacts/. Use after any UI, canvas, share or src/sim change, or when asked to verify, prove, screenshot or run the app.
---

# Verify Breakscale

Breakscale is a React + TypeScript + bun web app. `src/sim` is a pure discrete-event engine; the canvas, charts and share dialog are the surface a student touches. A change is not finished until a script has printed its real output (AGENTS.md). This skill is how you print it.

Everything goes through one helper, `.claude/skills/verify/bin/breakscale-ctl` (bun, JSON on stdout, `--help` on every subcommand). Run it from the repo root.

## Launch

```bash
bun install --frozen-lockfile                 # once per checkout
.claude/skills/verify/bin/breakscale-ctl launch
```

`launch` runs `bun run dev --port <free> --strictPort --host 127.0.0.1`, records the PID in `.verify-artifacts/.run/state.json`, then loads the app in headless Chrome and waits for the canvas (`.cv-surface`). Ready means the canvas rendered, not only that HTTP answered. It prints `{ok, url, port, pid}`. It refuses to start a second instance from the same checkout; the state is per checkout, so two worktrees run side by side on different ports.

The Vite log may say `Failed to run dependency scan ... @modelcontextprotocol/ext-apps`. That is the `mcp/` widget's own deps, not installed at the root. The app still works; ignore it.

No data dir, auth or seed is needed: the app runs entirely in the browser and starts from the `single-server` example. Share short links need the Cloudflare worker; fragment links (what `drive share-export` uses) do not.

## Doctor

```bash
.claude/skills/verify/bin/breakscale-ctl doctor
```

Read-only. Checks `node_modules`, a headless browser, git HEAD, the state file, PID alive, that the port's listener belongs to the process group we started, and `GET /` returns 200 with the Breakscale title. Exit 0 only if all pass. Run it first whenever something looks off, and never drive an instance doctor does not vouch for.

Browser: uses the bundled Playwright Chromium if installed, otherwise system Google Chrome (`channel: 'chrome'`), always headless. Nothing is downloaded. `BREAKSCALE_BROWSER=chrome|chromium` forces one.

## Drive

```bash
.claude/skills/verify/bin/breakscale-ctl drive <feature>
```

| Feature            | Journey                                                              |
| ------------------ | -------------------------------------------------------------------- |
| `build-topology`   | Add a component from the palette, see the ledger count, undo         |
| `run-simulation`   | Play 8 simulated seconds, read p50/p95/p99, throughput and the trace |
| `seed-determinism` | Same URL twice gives byte-identical readings; a 9s run must differ   |
| `share-export`     | Edit, Copy link, reopen from the fragment only, Save to a file       |

Each prints every check and exits 1 on a failed one. The recipes, with the handles used, live in `features/`; read the matching file before changing a journey. For anything the four journeys do not cover, write the Playwright steps against the same handles (ARIA roles and names first; `.cv-surface`, `.cv-ledger` and `.cv-ledger-time` are the only CSS hooks) and add a feature file.

One-off look at any state: `breakscale-ctl screenshot "/?preset=multi-region&paused=1&warmup=3000" --name multi-region`.

Deep links make a frame reproducible: `?preset=<id>&paused=1&warmup=<ms>&theme=light|dark` loads an example, advances the seeded engine exactly that many simulated milliseconds before first paint, and stays paused. Preset ids are in `src/sim/presets.ts`.

Pitfalls from AGENTS.md that bite here: a backgrounded tab suspends `requestAnimationFrame` and every number reads zero (the drive checks `document.visibilityState`); hard-reload before concluding anything is broken, stale HMR gives false diagnoses; use real pointer events, not `.click()`, when you test the canvas gesture layer.

## Evidence

Written to `.verify-artifacts/<date>-<feature>/` (gitignored): numbered screenshots, `main.aria.txt` where relevant, and `result.json` holding every check plus the measured numbers. Proof standards:

- Exercise the real user path (palette click, Play, Share dialog). Do not set engine state through internals.
- Capture the action and the resulting state: before and after, not only the last screen. Look at the screenshots; a green check on a blank page has happened.
- Numbers come from the app's own readouts or a script that printed them. Paste them in the PR, with where they came from. Percentiles must be measured, never estimated.
- Verify side effects alongside what is visible: the downloaded `.breakscale` file is parsed and its node count checked, the copied link is read back from the clipboard and opened from its fragment alone in a fresh context.
- Engine changes: say the determinism contract held (`seed-determinism`) and paste the vitest output of the narrow test that covers the change.
- For a UI change, include a screenshot in the PR (CONTRIBUTING.md).

## Cleanup

```bash
.claude/skills/verify/bin/breakscale-ctl cleanup          # --dry-run to preview
```

Kills only the process group recorded in `state.json` (never by process name), then removes the state file and server log. `.verify-artifacts/<date>-*` evidence is kept. Run it after a failed attempt too, so a broken run does not strand a server. Also `rm -rf` any `dist/`, `playwright-report/`, `test-results/` you created, and `node_modules` if the checkout is a throwaway worktree.

## Helpers

| Command                              | What it does                                                     |
| ------------------------------------ | ---------------------------------------------------------------- |
| `breakscale-ctl launch [--port N]`   | Start the dev server, wait until usable                          |
| `breakscale-ctl doctor`              | Read-only health check, exit 0 only if all pass                  |
| `breakscale-ctl drive <feature>`     | Run a journey headless, write evidence, exit 1 on a failed check |
| `breakscale-ctl screenshot [path]`   | Headless screenshot of any app path                              |
| `breakscale-ctl cleanup [--dry-run]` | Stop what this tool started; keep the evidence                   |

Errors are JSON `{ok:false, error, next}`; `next` says what to run.

## Test budget

The machine runs many agents at once. Run the narrowest test that covers the change, always with a worker cap, and never the whole suite. Use `bunx vitest`, not `bun test` (bun's own runner skips the jsdom setup and reports failures that are not real). Check `uptime` first; if load is high, wait.

| Change area                             | Run                                                                                                   |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `src/sim` engine, one behaviour         | `bunx vitest run src/sim/<file>.test.ts --maxWorkers=2`                                               |
| Determinism or seed handling            | `bunx vitest run src/sim/engine.test.ts -t determinism --maxWorkers=2`, then `drive seed-determinism` |
| New or changed example (preset)         | `bunx vitest run src/sim/presets --maxWorkers=2`, then `screenshot` it                                |
| Canvas, pointer layer, edges            | `bunx vitest run src/components/Canvas --maxWorkers=2`, then `drive build-topology`                   |
| Other component (Inspector, Metrics...) | `bunx vitest run src/components/<Name> --maxWorkers=2`, then `drive run-simulation`                   |
| App shell, url params, share            | `bunx vitest run src/App.url src/urlParams src/share --maxWorkers=2`, then `drive share-export`       |
| Copy or glossary text                   | `bunx vitest run src/copy.dashes src/sim/presets.copy --maxWorkers=2`                                 |
| `mcp/` server                           | `bunx vitest run mcp/src --maxWorkers=2` (root config includes it; no mcp deps needed)                |
| `extension/` (VS Code)                  | No unit tests. `bun run typecheck`; build is `bun run build:extension` and needs extension deps       |
| Types only                              | `bun run typecheck`                                                                                   |
| Styles                                  | Take a `screenshot` light and dark; `bunx vitest run src/theme.contrast --maxWorkers=2` for contrast  |

Visual regression (`bun run test:visual`) has committed baselines for linux and win32 only, none for macOS, so it fails on a Mac by design. Leave it to CI.

The full suite (`bun run test`, `bun run build`, `bun run lint`, `bun run format:check`) is for CI and the maintainer's pre-push hook. Do not run it in parallel with other work.
