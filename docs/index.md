# FragPipe 25 compatibility

The reference for the editor is the original [FragPipe 25.0 Java source](https://github.com/Nesvilab/FragPipe/tree/ad4794fa9b2bd5bbae3c8289fb69d00251227dc2). Tests construct the Swing panels and call FragPipe’s file writers. Browser verification needs no Java installation, analysis programs or licensed distribution.

## Replay the captures

From a checkout with Node 22.12 or newer and uv, run the following commands. Playwright starts a temporary loopback server with separate data, jobs and prepared database folders. Docker execution is disabled.

```sh
uv sync --frozen --group docs
npm ci --prefix frontend
(cd frontend && npx playwright install chromium)
npm run verify --prefix frontend
uv run --no-sync pytest --cov=fragpipe_web --cov-branch
```

The browser suite checks 74 built-in workflows before and after importing the download into a fresh page. Both downloads must match Java byte for byte. The separate semantic comparison checks decoded properties and includes a deliberately wrong value. The edited workflow comparison accounts for the different name in the comment on the first line. The application’s 74 bundled source presets remain unchanged.

## Capture from Swing

Use a graphical session, JDK 21, Node, Bash and curl. Run from the repository root. Set `JAVA_HOME` to the JDK. The [source ZIP](https://github.com/Nesvilab/FragPipe/archive/refs/tags/25.0.zip) and public batmass-io dependency are checksum pinned. Capture downloads the public library and uses the upstream Gradle wrapper with Maven Central dependencies.

```sh
archive="$HOME/Downloads/FragPipe-25.0-source.zip"
output="$(mktemp -d)/capture"
uv run --no-sync python scripts/check_upstream.py "$archive"
node tests/java/capture.mjs "$archive" "$output"
diff -ru tests/fixtures/fragpipe/25.0 "$output/fixtures"
```

The command requires a new output directory. It writes the full workflows, manifests, annotation, JUnit XML and compact fixtures there. Review any changed properties and test results before replacing the checked-in fixtures. Only copy the contents of `fixtures/`. JUnit reports can include local paths. A failed capture, a skipped test or a blocked process attempt invalidates the run.

### Scope of the mocks

- `tests/java/capture.mjs` extracts the release archive into a temporary directory. The test build excludes the installer, engine downloads, updater and job runner. It builds the panels through the upstream test helpers. The original archive and normal web execution path are untouched.
- Both `FragpipeLocations.checkMissing` overloads supply paths without inspecting installed assets. The .NET version probe returns a test value. Each Gradle test JVM loads `NoProcesses` before the tests. It rejects subprocess launches and records even background attempts. The guard uses the deprecated security manager available in JDK 21.
- The public batmass-io 1.36.5 jar supplies compile-time types. Seven incompatible methods in `GlycanDefinition`, `GlycoMassLoader`, `PlexDiaHelper` and `PairScans` fail immediately if called. The harness cannot run analysis.
- `BuiltInWorkflowSettingsTest.tabs` builds the twelve settings tabs on the event dispatch thread. `WorkflowExporter` loads and saves the presets. Config and Workflow are tested separately. The TMT case supplies the two channel assignments and output path in place of the modal dialog. `TmtiPanel.actionEditCreate` writes the file.
- `exports.json` stores zero-based replacement lines over the upstream text and a SHA-256 digest of each complete Swing export. The edited case starts from LFQ-MBR. The Java source archive supplies the input lines during capture. The browser and API tests independently reconstruct and verify the exact reference bytes using the bundled, unchanged input files. The only manifest substitution is the temporary root to `/data/`.

## Coverage by area

| Area | Evidence | Remaining limits |
| --- | --- | --- |
| Config and Workflow | Upstream Config tests, all preset replays, three sorted-selection manifests, BOM handling, malformed replicates, file filtering, batch editing and duplicate basenames | Installation availability and startup dialogs are outside the reference. File types start from the preset and can be changed manually. |
| DIA Pseudo MS2, Database and MSFragger | Edited Swing workflow, local FASTA preparation, FragMeta taxonomy selection, enzyme rules, mass and modification controls, Bruker bundles | The browser does not inspect raw instrument headers. |
| Validation and Quant | Linked validator changes, quantification exclusivity, DIA engine controls, TMT channels, filter models and incompatible workflow rejection | The TMT dialog itself is bypassed. |
| De Novo, Glyco and Library Builder | Original panel tests, edited workflow, all preset saves and raw keys | Native tools and custom glycan processing are outside this test. |
| Skyline, Special Reports and Downstream | Preset round trips, edited report and downstream options, original Skyline enablement tests | Native viewers cannot open in the browser. |
| Run | Sub-mzML threshold and linked print-decoys setting, file previews, stale responses, synthetic cancellation, resume, logs and result download | Commands are illustrative. Simulation produces synthetic output. |

The recorded run used macOS arm64, JDK 21 and Gradle 8.7. All 142 selected upstream tests and two capture tests passed with no skips. A repeated capture produced identical fixtures. The browser suite checks all 14 tabs and access to 500 settings. It does not cover every individual enabled state or native dialog. No scientific result equivalence is claimed.

## Optional worker checks

Real worker checks are separate from the reference workflow. With a licensed image and compatible Linux host, the opt-in integration test invokes a headless dry run.

```sh
FRAGPIPE_RUN_DOCKER_E2E=1 uv run --frozen pytest tests/core/test_equivalence.py
```

For a scientific result comparison, supply matching desktop and worker runs with the same versions, data, database and settings. The comparison checks workflow values, sample assignments, identifier overlap and quantitative differences for recognized output tables.

```sh
uv run --frozen python scripts/verify_gui_vs_docker.py \
  --gui-workflow desktop/fragpipe.workflow --web-workflow job/fragpipe.workflow \
  --gui-manifest desktop/fragpipe-files.fp-manifest --web-manifest job/fragpipe-files.fp-manifest \
  --gui-results desktop/output --docker-results job/output
```
