# FragPipe in Browser

The project provides a local Lit interface to FragPipe 25.0. Keep the Python project at the repository root. Follow the FGCZ Python template and the setup in [README.md](README.md).

## Commands

| Task | Command |
| --- | --- |
| Install Python and documentation dependencies | `uv sync --frozen --group docs` |
| Install browser dependencies | `npm ci --prefix frontend` |
| Build the UI before tests or packaging | `npm run build --prefix frontend` |
| Build and test the UI in Chromium | `npm run verify --prefix frontend` |
| Capture the Java reference with a JDK 21 and a display | `node tests/java/capture.mjs /path/to/FragPipe-25.0-source.zip /tmp/new-capture` |
| Start the local app | `uv run --frozen fragpipe-web` |
| Test the API | `uv run --frozen pytest tests/test_main.py` |
| Run fast checks | `uv run --no-sync pre-commit run --hook-stage pre-commit --all-files` |
| Run full checks | `uv run --no-sync pre-commit run --hook-stage pre-push --all-files` |
| Audit dependencies | `uv run --no-sync pre-commit run dependency-audit --hook-stage manual --all-files` |

Use uv for all Python dependencies and keep `uv.lock` in sync with `pyproject.toml`. Keep package markers empty and import concrete modules. Use Cyclopts for the CLI and Loguru for logging. Mirror source files in `tests/`. Keep Ruff, strict Pyright, deptry and the 100% line and branch coverage checks passing. Add user-visible changes under Unreleased in `CHANGELOG.md`.

## Code and data

- `src/fragpipe_web/main.py` serves the API, server-sent events and the Vite output under `src/fragpipe_web/static/`. Keep the request and response types aligned with `frontend/src/api.ts` and `frontend/src/types.ts`.
- `frontend/src/app.ts` registers the Lit components. Keep state in `shell/session.ts`, pure transitions in `model/`, rendering in `render/` and library imports in `shared/`. Make raw parameters available alongside dedicated controls.
- The original Java Swing panels and writers establish the reference. Keep executable mocks in the isolated capture build. Regenerate fixtures only with the upstream source archive and review the diff. Never use a browser export to update a reference. Browser tests use temporary local folders and disable real execution.
- `src/fragpipe_web/core/local_data.py` maps the configured host directory to the web process and the worker. Keep browsing, manifest validation and FASTA reads within the permitted directories. Never follow links outside them.
- `core/workflows.py` reads the upstream files in `src/fragpipe_web/data/`. Keep all 74 presets unchanged. Use the Java properties codec for escaped separators and continuation lines. Test every preset through load and export. Portable workflows omit RAM, threads, workdir, local configuration and the DIA-NN executable path. The worker copy can retain the executable path.
- Preserve the desktop selection rules for quantification, DIA engines and PSM validation. Percolator requires pepXML and PIN. Keep Koina defaults out of the preset normalization step. Strip retired version 24 keys on import.
- `core/manifest.py` handles manifests, TMT annotations, preflight checks and the estimated tool sequence. `core/equivalence.py` compares configurations and recognized output tables. See [compatibility checks](docs/index.md).
- `core/fasta_manager.py` uses contaminant status and accession for deduplication. Preserve the `contam_` convention, avoid reversing existing decoys twice, generate safe filenames and ignore index files in the prepared FASTA list.
- `core/docker_runner.py` handles worker launch, job state, cancellation, resume and explicit simulation. Never substitute synthetic output when a real job fails.

## Operating constraints

Use `.env` for the absolute host data directory. Keep the default Compose service on loopback with Docker execution disabled. Only the optional worker override mounts the Docker socket. Sibling containers use host paths for data, jobs and databases. The worker needs write access for temporary files and FASTA indexes. Keep local data, job outputs, licenses, distribution archives, generated static assets and environment files out of Git.

The worker targets Linux amd64 and requires the licensed archive, Java 17, libgomp and the .NET runtime for O-Pair. FragPipe 25 bundles the core engines. Avoid the obsolete `--config-tools-folder` flag. FragCast may encounter unsupported CPU instructions under Apple Silicon emulation. Test real runs on compatible hardware before claiming execution parity.
