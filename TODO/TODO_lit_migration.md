# Lit migration and FragPipe 25.0 UI reference

Work is on `codex/fragpipe-ui-only`, based on `codex/standalone-fragpipe` at `8b6508409cc7a6f721f2d3d47416e182ae3feb96` with the standalone changes still in the working tree. The pre-migration tree was saved locally as `e03da85ccd5aeefb951ea34e51467e7bca11f4ec` for rollback. Only the original Java UI supplies reference outputs. No FragPipe analysis is needed.

## Java reference

- [x] Build the [pinned 25.0 source](https://github.com/Nesvilab/FragPipe/tree/ad4794fa9b2bd5bbae3c8289fb69d00251227dc2) in a temporary directory and isolate executable checks. Fail on any process launch in the test JVM. Keep original Swing settings and file writers. See the [capture instructions and limitations](../docs/index.md).
- [x] Run the selected upstream tests and capture cases in a graphical JDK 21 session. All 144 passed with zero skips. Repeating the capture reproduced the checked-in [reference files](../tests/fixtures/fragpipe/25.0/).
- [x] Run `WorkflowExporter` on all 74 source presets. Save an additional LFQ-MBR workflow from the [cross-tab edits](../tests/java/edits.properties). Supply the TMT dialog inputs for Plex1 and capture its actual output.
- [x] Use `TabWorkflowSortedSelectionTest` to add `c.raw`, `a.raw`, `e.raw`, `b.raw` and `d.raw` in that order. Use DDA, experiment `exp` and blank replicates. Save the three Java manifests before browser replay.

| Capture | Actions in both interfaces | Verified result |
| --- | --- | --- |
| ascending | Sort by path ascending, select the first two rows and set DIA | Only a and b change |
| descending | Sort descending, select the first row and set DIA | Only e changes |
| remove | Sort ascending, select the first two and remove | c, e and d remain in original insertion order |

## Browser replay and standardization

- [x] Use the APB Studio architecture with Lit 3.2.1, TypeScript 7.0.2, Vite 8.3.8, Tabulator 6.5.2, CodeMirror 6, plain CSS and tsx 4.23.15. Vite is on a patched 8.3 release following the npm audit. Remove JSX, React and Tailwind.
- [x] Use strict TypeScript, light DOM, shared library adapters, pure models and a single session owner. Check dependency cycles, module boundaries, package versions and element registration with [Node tests](../tests/web/).
- [x] Serve a production build in an isolated local FastAPI session. Verify displayed settings, downloads, page reload, import and re-export for every preset. Compare both downloads byte for byte to Swing and reject a deliberately incorrect reference.
- [x] Replay the edited workflow, three sorted manifests and two-channel annotation. Compare the edited workflow after accounting for its filename comment. See [Swing replay](../frontend/e2e/swing.spec.ts).
- [x] Check desktop order of all 14 tabs, 500 editable raw controls, duplicate paths, nested file selection, Bruker bundles, generated-file exclusion, experiment naming, invalid replicates, BOM handling, preset reset, keyboard navigation, component reconnect, stale previews and synthetic queue operations. See [browser tests](../frontend/e2e/browser.spec.ts).
- [x] Restore the Swing tab strip, icons, Workflow panel order, LC-MS assignment controls, MSFragger columns and paired modifications tables. Check keyboard movement, desktop and narrow layouts, custom assignments and preservation of settings across views.
- [x] Keep Java refresh explicit. CI uses the checked-in captures and retains browser traces and screenshots on failure.
- [x] Verify the Docker image and separately installed wheel serve the same Vite assets. Run FGCZ hooks, Python coverage, package smoke and documentation build. Keep real execution disabled in the default web service.

## Measurements before restoring the desktop layout

The production entry bundle has 93.43 kB of JavaScript and 9.87 kB of CSS before transfer compression. The grid and editor load on demand. A local Chromium smoke run against Compose reached LFQ-MBR in 71 ms and switched to TMT16 in 29 ms. Importing a synthetic 1,000-row manifest took 39 ms to the first visible row. Applying DIA to the table took 12 ms to the first updated row. These are individual observations on macOS arm64, not performance guarantees.

## Remaining desktop comparisons

- [ ] Expand individual control-state and warning comparisons beyond the saved-file cases. In particular, exercise the full set of DIA locks, glycan editing dialogs, validation warning text and report visibility combinations.
- [ ] Keep native viewer launches, analysis, scientific output comparisons and licensed worker checks separate from UI acceptance. None of those is required for browser exports.
