# Python server review

**Request changes.** The local editor can silently change an acquisition type, lose an imported modification or replace a prepared database. The result comparison can also report success with no quantitative measurements checked. Address these before relying on a handoff to the worker or using comparison results for acceptance.

Reviewed the working tree on `codex/fragpipe-ui-only` on 16 December 2026. The base commit is `8b65084`. The Python package and tests are uncommitted. This review covers the local FastAPI application and its Python modules. It makes no changes to the implementation, reference fixtures or running service.

## Change map

[The HTTP handlers](../src/fragpipe_web/main.py) accept workflow, manifest, FASTA and job requests. [Local path mapping](../src/fragpipe_web/core/local_data.py) translates host and container names. [Workflow parsing](../src/fragpipe_web/core/workflows.py) and [manifest serialization](../src/fragpipe_web/core/manifest.py) feed both downloads and job preparation. [The job manager](../src/fragpipe_web/core/docker_runner.py) builds previews, writes inputs, launches simulations or workers, and streams logs. [Comparison code](../src/fragpipe_web/core/equivalence.py) supports both HTTP configuration checks and the [result verification CLI](../scripts/verify_gui_vs_docker.py).

## Blocking issues

### 1. Untyped Bruker runs can change from DIA to DDA on import

[manifest.py, lines 101–125 and 152–155](../src/fragpipe_web/core/manifest.py#L101) defaults to DDA after the filename checks. The original [Java manifest reader](https://github.com/Nesvilab/FragPipe/blob/ad4794fa9b2bd5bbae3c8289fb69d00251227dc2/FragPipe-GUI/src/main/java/org/nesvilab/fragpipe/tabs/TabWorkflow.java#L1506-L1538) passes a missing or blank fourth column to [InputLcmsFile.guessDataType](https://github.com/Nesvilab/FragPipe/blob/ad4794fa9b2bd5bbae3c8289fb69d00251227dc2/FragPipe-GUI/src/main/java/org/nesvilab/fragpipe/api/InputLcmsFile.java#L112-L129), which has a final DIA rule for `.d` directories.

I ran the 25.0 Java constructor and the Python manifest endpoint on the same paths. Java returned DIA for both `/data/sample.d` and the ProteoBench bundle ending in `Alpha_01_11494.d`. Python returned DDA for both. Both returned DDA for `/data/dda_test.d`. Explicit acquisition labels are a separate case. This affects the file type written back to the manifest and the diaTracer step in the preview.

Port the Java precedence and case rules, including the final bundle check. Add regression cases for omitted, blank and explicitly supplied data types. Keep the earlier DDA rule ahead of the bundle check.

### 2. Preparing a second FASTA can replace a database that a saved workflow still references

[fasta_manager.py, lines 295–356](../src/fragpipe_web/core/fasta_manager.py#L295) builds a name from the date, coarse option flags and sanitized source name, then writes directly to that path. Different source directories, different contents, decoy prefixes and contaminant sets can produce the same destination. I prepared the same filename twice with different prefixes and confirmed that the first returned path now contained the second database. Resume checks the workflow text, so an unchanged database path can conceal this change.

Publish each prepared file under a unique, immutable name, with no replacement of previous files. Use a temporary file in the same workspace and publish it only after writing succeeds. Reject linked destinations and skip symlinks during [workspace enumeration](../src/fragpipe_web/core/fasta_manager.py#L491), consistent with the [local browser](../src/fragpipe_web/core/local_data.py#L141). Test simultaneous preparations, same-name inputs from different datasets, changed options and interrupted writes. Verify that the first file's bytes remain unchanged.

### 3. Decoy labels change between inspection, preparation and reuse

[Inspection](../src/fragpipe_web/core/fasta_manager.py#L178) recognizes `XXX_`, while [preparation](../src/fragpipe_web/core/fasta_manager.py#L240) omits it from its built-in prefixes. With one target and one `XXX_` entry, inspection found one decoy. Preparing with the default settings then counted both entries as targets and produced four records. Separately, preparing with `custom_` reported one decoy, but [reopening the prepared list](../src/fragpipe_web/core/fasta_manager.py#L486) reported zero and returned `rev_`. The [database selector](../frontend/src/render/database.ts#L121) writes that returned prefix into the workflow.

Share one classification rule and retain the actual prefix alongside each prepared database. Check the full prepare → list → select → inspect cycle for standard, custom and pre-existing prefixes. Reject ambiguous mixed prefixes or require an explicit resolution.

### 4. Invalid modification rows disappear from downloads while remaining in the run preview

[workflows.py, lines 766–794](../src/fragpipe_web/core/workflows.py#L766) skips rows with an invalid column count or a failed number conversion. [Import and export](../src/fragpipe_web/main.py#L191) keep both raw text and the parsed table, then export the parsed table. [Job preparation](../src/fragpipe_web/core/docker_runner.py#L190) uses the raw value. I imported one valid row and one invalid row. The download silently lost the invalid row while the execution preview retained both. The [equivalence check](../src/fragpipe_web/core/equivalence.py#L90) uses the same permissive parser and can hide the loss.

Reject invalid rows with their table name and row number, or preserve them with a visible warning and block inconsistent exports. Use the same validated serialization for portable and execution copies except for documented machine settings. Two bundled isoDTB DIA presets also showed textual differences in mass rounding between those paths. Those rounding differences alone do not establish a scientific mismatch.

### 5. Quantitative comparison passes with the candidate intensity column missing

[equivalence.py, lines 238–283](../src/fragpipe_web/core/equivalence.py#L238) checks only shared quantitative headers. With matching protein IDs, removing the entire intensity column from the candidate produced `passed=True`, zero checked columns, a minimum R² of 1 and a median relative error of 0. Empty measurements receive ideal defaults. Missing identifier headers can also leave empty or collapsed key sets. This affects the [result verification CLI](../scripts/verify_gui_vs_docker.py#L103), independently of the byte-for-byte browser fixture tests.

Validate required identifier columns, report duplicate identifiers, and account for every expected quantitative column. Distinguish an identifier-only check from a quantitative pass. Missing columns, no usable pairs and insufficient pairs for a correlation need explicit outcomes. Test a dropped sample column, all-missing values, header-only files and duplicate IDs.

## Required changes

### 6. Manifest comparison fails or gives false confidence with duplicate filenames

[equivalence.py, lines 164–191](../src/fragpipe_web/core/equivalence.py#L164) strips directories by default, then sorts tuples containing optional replicate values. Comparing a manifest to itself returned HTTP 500 for two `sample.raw` files in different folders with the same experiment and replicates blank and 1. Python tried to order `None` and an integer. With numeric replicates, changing one source folder still yielded `equivalent=True`.

Compare multisets without ordering nullable fields. Preserve the intended cross-machine comparison for unique basenames, but report ambiguous duplicates or use an explicit root mapping. Test both the self-comparison and a swap of two same-name inputs between experiments.

### 7. Cancellation reports completion before the worker exit is confirmed

[docker_runner.py, lines 544–559](../src/fragpipe_web/core/docker_runner.py#L544) signals the Docker client, cancels the coroutine reading its output and waits for that coroutine. This bypasses [the process wait](../src/fragpipe_web/core/docker_runner.py#L629). A mocked process with no exit status left the job marked `CANCELLED` with zero calls to `wait()`. [The existing test](../tests/core/test_docker_runner.py#L165) checks that termination was requested. A real container surviving cancellation was not tested.

Keep the job in a stopping state until worker shutdown is confirmed. Track the container independently of the client, handle cancellation during startup, await cleanup with a timeout and prevent resume until shutdown succeeds. Test a delayed exit and a second request to resume during cleanup.

### 8. An output listing error leaves live log subscribers waiting indefinitely

[docker_runner.py, lines 590–606](../src/fragpipe_web/core/docker_runner.py#L590) sets the terminal state before collecting output files. If collection raises, the call to close subscribers never runs. I simulated an output directory read failure. The record said `COMPLETED`, the task raised, and the subscribed queue never received the terminal marker required by [the streaming endpoint](../src/fragpipe_web/main.py#L330).

Always close subscribers in an independent cleanup block. Report the output listing failure separately from the worker outcome. Test that a connected stream receives exactly one terminal event even when files disappear during enumeration.

### 9. Preview accepts resumes that submission rejects

[main.py, lines 278–284](../src/fragpipe_web/main.py#L278) looks up the previous directory without checking eligibility or saved inputs. [Submission](../src/fragpipe_web/core/docker_runner.py#L477) does both. An unknown job ID and a cancelled simulation with a changed mass tolerance each produced an empty validation issue list, followed by HTTP 400 on submission.

Use the same read-only eligibility and input checks in preview and submission. Recheck at submission time. Cover unknown jobs, wrong execution modes, changed inputs and a valid resume. The [simulation test](../tests/test_main.py#L90) currently expects a clean preview for a resume without an ID.

### 10. The workflow properties codec drops valid Java properties

[workflows.py, lines 582–628](../src/fragpipe_web/core/workflows.py#L582) strips trailing spaces and recognizes only equals and colon separators. [The writer](../src/fragpipe_web/core/workflows.py#L740) escapes values but emits decoded keys verbatim. Java 21 loaded `workflow.threads 24` as a property and preserved a trailing value space. Python discarded the property and the space. An escaped colon in a key became a separator after export and re-import.

Use Java-compatible separator and whitespace handling, and escape keys separately. Add round-trip fixtures from Java for whitespace-separated properties, trailing spaces, escaped keys and continuations. The bundled preset tests alone do not exercise those cases.

### 11. Corrupt gzip files produce HTTP 500 across three FASTA routes

[The shared decoder](../src/fragpipe_web/core/fasta_manager.py#L479) calls gzip decompression directly. The [upload](../src/fragpipe_web/main.py#L429), [local preparation](../src/fragpipe_web/main.py#L464) and [inspection](../src/fragpipe_web/main.py#L500) routes all returned HTTP 500 on the same invalid compressed input. The upload handler also performs decompression, parsing and file writing synchronously after awaiting the upload.

Translate malformed and truncated compressed input into a consistent client error. Keep filesystem failures distinct. Move CPU-heavy processing out of the event loop and bound expanded input size. Test invalid headers, a truncated stream, a valid gzip file and an empty database.

## Worker integration to verify before enabling TMT

### 12. The annotation download test does not prove that the worker uses the selected samples

[The server](../src/fragpipe_web/core/docker_runner.py#L194) builds annotation paths by experiment and [writes them](../src/fragpipe_web/core/docker_runner.py#L502) below the output directory. In a temporary job the manifest referenced `/data/sample.raw`, the annotation was under `/job/output/Plex1/annotation.txt`, and neither the workflow nor the launch arguments supplied that file path. [FragPipe 25.0](https://github.com/Nesvilab/FragPipe/blob/ad4794fa9b2bd5bbae3c8289fb69d00251227dc2/FragPipe-GUI/src/main/java/org/nesvilab/fragpipe/tools/tmtintegrator/TmtiPanel.java#L960-L995) looks beside the spectral inputs for one annotation file, and [falls back to generated labels](https://github.com/Nesvilab/FragPipe/blob/ad4794fa9b2bd5bbae3c8289fb69d00251227dc2/FragPipe-GUI/src/main/java/org/nesvilab/fragpipe/tools/tmtintegrator/TmtiPanel.java#L712-L737) if no path is set. The exact end-to-end worker outcome remains unverified. I also confirmed that duplicate experiment annotations silently keep only the last entry.

Exercise annotation discovery in the isolated Java harness with distinctive sample labels and the same directory layout as a submitted job. Verify the file Java actually selects. Stage the inputs per experiment if needed, without modifying the source data. Reject duplicate or unmatched experiment mappings before creating files.

## Verification and scope

- Final Python run with uv, isolated workspaces and real execution disabled passed 52 tests. The licensed worker test was skipped. Coverage was 100% of measured lines and branches. Ruff lint, Ruff formatting and strict Pyright passed.
- Concurrent working-tree changes corrected an initial simulation fixture failure and check failures. The final results above come from reruns. No fixes were applied as part of this review.
- Additional checks used in-process HTTP requests, synthetic local files, a mocked worker, output listing fault injection, Java 21 properties and the original FragPipe 25.0 input class. The 74 preset comparison examined preview versus export. It did not regenerate the Swing fixtures.
- No analysis engine ran, no UniProt request was made, and the live MuMDIA collection and jobs were left untouched.

## Verdict and next steps

**Request changes.** Start with regression tests for the Bruker import, database immutability and decoy handling. Then unify workflow serialization and make comparison failures explicit. Keep real worker acceptance separate until the cancellation and TMT handoff tests cover the actual process and file layout.
