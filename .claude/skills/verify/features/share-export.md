# Share and export

A student shares an edited design as a link, or saves it to a `.breakscale` file; both must reproduce the edit, not the example it started from.

## Sub-features

- `share-copy` copies a fragment link to the clipboard.
- `share-open` reopens the design from the fragment alone.
- `share-file` downloads the design as a `.breakscale` JSON file.

## How to get to it (user POV)

- Button `Share` in the top bar opens dialog `Share`.
- In the dialog: button `Copy link` and button `Save to a file`.

## Driving it with breakscale-ctl

Preconditions:

- `doctor` passes.
- No `VITE_SHARE_API` set (the default), so links are fragment links (`#d3...`). Short links need the Cloudflare worker (`bun run dev:links`) and are not covered.

- **Edit.** Run `breakscale-ctl drive share-export`. It boots `/?preset=cache-aside&paused=1` (`4 components`), clicks `Load balancer` in the palette, and the ledger reads `5 components`.
- **Open dialog.** Click `Share`. Dialog `Share` shows region `This design`. Screenshot `1-share-dialog.png`.
- **Copy.** Click `Copy link`, then read the clipboard (context has clipboard permissions). The text starts with the instance URL and contains `#d`.
- **Reopen.** Take only the `#...` fragment, open `<instance>/<fragment>` in a fresh context with empty storage and no `?preset=`. The ledger reads `5 components`. Screenshot `2-link-reopened.png`.
- **File.** Click `Save to a file`; the download is saved as `design-<date>.breakscale`. Parse it: `topology.nodes` has 5 entries.
- **Proof.** `result.json` has `measured.link` and `measured.file` (name, bytes); the file itself is kept next to the screenshots.

## Gotchas

- Reopening the copied link as-is is weak proof: it carries `?preset=cache-aside`, which alone loads 4 components. The drive strips it to the fragment on purpose.
- Clipboard reads need `clipboard-read` permission; a context without it fails with a permissions error, not a product bug.
- The file name takes the design name when one is set (`cache-aside-...` for a loaded example title); do not assert the prefix.
- Importing a saved file back is a separate flow and is not driven yet.
