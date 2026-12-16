# AGENTS.md — Developer & AI Agent Guide for `fragPipe_inBrowser`

## 1. Project Overview

**FragPipe-in-Browser (`fragpipe-web`)** is a browser-native web interface and headless Docker execution engine for **[Nesvilab FragPipe v25.0](https://github.com/Nesvilab/FragPipe)**, built for the Functional Genomics Center Zurich (**FGCZ**) to integrate directly as an external LIMS web application in **B-Fabric**.

- **Frontend (`frontend/`):** TypeScript, React 19, Vite 6, Tailwind CSS v4 (`lucide-react` icons). Mirrors all **14 consolidated FragPipe v25.0 GUI tabs** and **74 official `.workflow` presets** (`500` indexed schema parameters).
- **Backend (`backend/`):** Python `>= 3.11`, FastAPI, Pydantic v2, `httpx`. Parses/serializes FragPipe `.workflow`, `.fp-manifest`, and TMT `annotation.txt` files, prepares Philosopher-compatible target/contaminant/decoy FASTA databases (local upload or live UniProt stream), executes `fragpipe --headless` inside a sibling Linux Docker worker container with live Server-Sent Events (SSE) log streaming, and stages outputs back to B-Fabric as MD5-verified Workunits + Resources.
- **Containers (`docker/`, `docker-compose.yml`):**
  - `docker/Dockerfile.web`: Multi-stage Node 22 + Python 3.12 web server (includes standalone `docker:27-cli` binary for sibling worker launches) serving both SPA and `/api` on port `8000`.
  - `docker/Dockerfile.fragpipe-worker`: Headless Ubuntu 24.04 (`linux/amd64`) worker image (`fgcz/fragpipe-headless:25.0`).
- **Version Tags:** `v0.1.0-fragpipe24` preserves the initial FragPipe v24.0 snapshot; `main` targets **FragPipe v25.0** (`v0.2.1-fragpipe25+`).

---

## 2. Repository Map

```text
fragPipe_inBrowser/
├── AGENTS.md                           # This guide (architecture, invariants, commands, gotchas)
├── README.md                           # User, operator & FGCZ deployment documentation
├── docker-compose.yml                  # Single-command web app stack (port 8000)
├── docker/
│   ├── Dockerfile.web                  # Web UI + FastAPI + docker-cli container
│   └── Dockerfile.fragpipe-worker      # Ubuntu 24.04 headless FragPipe v25.0 worker image
├── backend/
│   ├── pyproject.toml                  # Python runtime & dev dependencies (uv / pip)
│   ├── app/
│   │   ├── main.py                     # FastAPI REST + SSE routes & compiled SPA static mount
│   │   ├── core/
│   │   │   ├── workflows.py            # .workflow Java .properties codec, 14-tab schema, GUI invariants, v24->v25 migration
│   │   │   ├── manifest.py             # .fp-manifest & TMT annotation.txt codec, pre-flight validation, v25.0 CLI DAG preview
│   │   │   ├── fasta_manager.py        # Local (.fasta/.gz) & UniProt REST downloader + Philosopher contam_ / rev_ decoys
│   │   │   ├── docker_runner.py        # Async sibling Docker & DAG simulation runner (--resume, --dry-run) + SSE logs
│   │   │   ├── bfabric_bridge.py       # B-Fabric LIMS session/resource reader & MD5 Workunit staging (mock + live bfabricPy)
│   │   │   └── equivalence.py          # 3-tier GUI-vs-Docker equivalence comparator (.workflow, .fp-manifest, TSV Jaccard/R²)
│   │   └── data/
│   │       ├── workflows/              # All 74 official upstream FragPipe v25.0 .workflow templates (treat as read-only upstream truth)
│   │       ├── fasta/                  # Bundled Philosopher cRAP (118), Universal (381), Biognosys & Pierce iRT FASTAs
│   │       ├── enzyme-defs-supported.txt # Official 23 enzymes (incl. HTA) + null
│   │       └── ui.translations         # Official FragPipe v25.0 GUI <-> .workflow enum translations
│   ├── scripts/
│   │   └── verify_gui_vs_docker.py     # Standalone CLI QA tool comparing desktop GUI vs Docker headless outputs
│   └── tests/
│       ├── test_engine.py              # Workflow round-trip, API/SSE integration, v25 DAGs, v24 migration tests
│       ├── test_gui_equivalence.py     # 100% lossless export check across all 74 presets + TSV equivalence tests
│       └── test_fasta_manager.py       # Decoy reversal, contaminant dedup, gzip upload & UniProt streaming tests
└── frontend/
    ├── package.json
    └── src/
        ├── App.tsx                     # Top B-Fabric bar, 14-tab router, preset loading & execution state
        ├── api.ts                      # Typed REST API client
        ├── types.ts                    # Shared TypeScript interfaces matching FastAPI Pydantic models
        └── components/
            ├── TabWorkflowView.tsx     # Preset selector, Configured Parameters by Tab summary, .fp-manifest editor
            ├── TabMsfraggerView.tsx    # MSFragger 4.5 parameters, 23 enzymes, fix/var Mod tables, FragDbSplitter
            ├── DomainTabsViews.tsx     # Config, DIA Pseudo MS2, Database, Validation, De Novo, Glyco, Library Builder, Quant, Special Reports, Downstream, Skyline
            ├── TabRunView.tsx          # Pre-flight validation, .workflow/.fp-manifest/CLI preview, SSE console, Run Queue & Workunits
            └── ParamControls.tsx       # Reusable controls + RawNamespaceParamsAccordion (exposes all 500 schema keys)
```

---

## 3. Standard Build, Run & Test Commands

### Frontend (`frontend/`)
```bash
cd frontend
npm install
npm run build   # Runs `tsc -b && vite build` -> outputs to frontend/dist/
npm run dev     # Vite HMR dev server on :5173 (proxies /api -> :8000)
```
> **Important:** Always run `npm run build` before `pytest` whenever `frontend/index.html` or static SPA title/assets change, because `backend/tests/test_engine.py` verifies `GET /` serves the compiled SPA from `frontend/dist/`.

### Backend (`backend/`)
```bash
cd backend
uv sync --extra dev
uv run pytest -v
uv run uvicorn app.main:app --reload --port 8000
```

### Docker Web Stack & Headless Worker
```bash
# Start web UI + FastAPI engine on http://localhost:8000
docker compose up --build

# Build headless FragPipe v25.0 worker (requires FragPipe-25.0-linux.zip from https://fragpipe.info/fragpipe/ in repo root)
docker build --platform linux/amd64 \
  -f docker/Dockerfile.fragpipe-worker \
  -t fgcz/fragpipe-headless:25.0 .
```

---

## 4. FragPipe v25.0 Domain Invariants (Must Not Break)

1. **Lossless Java `.properties` Escaping (`backend/app/core/workflows.py`):**
   - FragPipe `.workflow` files are written by `java.util.Properties` / `WorkflowExporter`, which backslash-escapes `=`, `:`, and `#` inside values (e.g., `ptmprophet-rs.cmdline`, `msfragger.mass_offsets_detailed`, `msbooster.koina-url`).
   - Always use `parse_workflow_text()` and `serialize_workflow_text()` — never parse `.workflow` lines with naive `split("=")`.
   - **Contract:** Every file in `backend/app/data/workflows/*.workflow` (all 74 presets) must round-trip through `GET /api/workflows/{name}` -> `POST /api/workflows/export` with **zero key or value diffs** (`test_all_74_v25_presets_export_100_percent_equivalent_to_upstream_gui`).

2. **Portable `.workflow` Filtering (`filter_props_for_workflow`):**
   - Machine-local keys (`workflow.ram`, `workflow.threads`, `workdir`, `fragpipe-config.*`, and `diann.executable-path`) must be excluded when exporting portable `.workflow` files, matching upstream `TabWorkflow.saveWorkflow`.

3. **Coupled GUI Widget Invariants (`normalize_gui_invariants`):**
   - **Single-step `TabQuant` rule (`TabQuant.keepMostSpecific`):** FragPipe v25.0 allows at most **one** quantification module enabled per run (`DIA` `dia.run-dia-quant` > `Isobaric` `tmtintegrator.run-tmtintegrator` > `MS1` `quantitation.run-label-free-quant`). Both `QuantTabView` in React and `normalize_gui_invariants` in Python enforce this mutual exclusivity.
   - **DIA engine XOR (`DiaQuantification`):** `fragdia.run-fragdia` and `diann.run-diann` are mutually exclusive radios when `dia.run-dia-quant=true`.
   - **PSM validation XOR (`PSMValidation`):** `percolator.run-percolator` and `peptide-prophet.run-peptide-prophet` are mutually exclusive; enabling Percolator must ensure `msfragger.output_format` includes `pin` (e.g., `pepXML_pin` or `tsv_pepXML_pin`).
   - **Do not mutate built-in preset defaults inside `normalize_gui_invariants`:** e.g., `citrullination.workflow` ships upstream with `msbooster.model=Koina` and an empty `msbooster.koina-url=`. Auto-filling the public Koina URL belongs in the UI `onChange` handler (`ValidationTabView`) and pre-flight `validate_inputs()`, not in `normalize_gui_invariants()`, so preset round-trip tests remain 100% faithful to upstream.

4. **Legacy FragPipe v24.0 Workflow Migration (`migrate_legacy_workflow_dict`):**
   - Retired v24 keys/prefixes (`crystalc.*`, `ptmprophet.*`, `freequant.*`, `fpop.*`, `metaproteomics.*`, `diann.run-dia-nn`, `diatracer.run-diatracer`, `ionquant.run-ionquant`, `workflow.input.data-type.*`) are automatically stripped when importing user `.workflow` files via `POST /api/workflows/parse`.

5. **Philosopher-Compatible FASTA Construction (`backend/app/core/fasta_manager.py`):**
   - Contaminants use `contam_` header prefix (`crap118` or `universal381`), decoys use `rev_` prefix with exact reversed amino acid sequence (`seq[::-1]`), and deduplication keys on `(is_contam, accession)` so an already-prepared FASTA is never double-reversed (`rev_rev_`).
   - Generated FASTA filenames must satisfy FragPipe's `TabDatabase.disallowedFastaPattern` (`[^A-Za-z0-9_:\\/.+-]` forbidden).
   - `list_prepared_fastas()` must strictly filter extensions to `(".fas", ".fasta", ".fa")` so MSFragger's binary `*.fas.1.pepindex` cache files in `databases_workspace/` are never read as FASTA text.

---

## 5. Docker & Cross-Platform Operational Rules

1. **Sibling Container Host-Path Translation (`docker_runner.py`):**
   - When `fragpipe-web` runs inside Docker Compose and launches `fgcz/fragpipe-headless:25.0` via `/var/run/docker.sock`, volume bind sources are resolved by the **host** Docker daemon. Always respect `FRAGPIPE_HOST_JOBS_DIR`, `FRAGPIPE_HOST_DB_WORKSPACE`, and `FRAGPIPE_DATA_MOUNT` when constructing `docker run -v` flags.
2. **Data & FASTA Mounts Must Be Writable (`rw`, Not `:ro`):**
   - **MSFragger 4.5** writes temporary `.pepXML` and `.pin` files next to input `.mzML`/`.raw` files before `org.nesvilab.utils.FileMove` moves them into `/job/output/`, and writes cached `*.pepindex` files next to the FASTA database. Mounting LC-MS data or FASTA directories `:ro` will pass `--dry-run` but fail during real MSFragger execution with `Read-only file system`.
3. **Linux Worker Dependencies (`docker/Dockerfile.fragpipe-worker`):**
   - FragPipe v25.0 no longer uses Python (EasyPQP was replaced by Rust `FragSpecLib`) or Mono (RawFileReader 8.0.42 reads Thermo `.raw` natively on Linux).
   - Required Ubuntu 24.04 packages: `openjdk-17-jdk`, `dotnet-runtime-6.0` (for O-Pair), and **`libgomp1`** (GNU OpenMP, required by `percolator`).
   - `--config-tools-folder` is deprecated and ignored by FragPipe v25.0 (`MSFragger`, `IonQuant`, `diaTracer`, `FragDIA`, `FragCast`, and `FragNovo` are bundled inside `FragPipe-25.0-linux.zip`).
4. **Apple Silicon (M-Series macOS) Emulation Note:**
   - All Linux binaries in FragPipe v25.0 run under Docker Desktop Rosetta (`--platform linux/amd64`), **except `fragcast`**, which uses x86 AVX instructions not emulated by Rosetta (`exit code 132 / SIGILL`). On Apple Silicon Macs, set `msbooster.model=Koina` (`https://koina.wilhelmlab.org:443/v2/models/`) or `msbooster.run-msbooster=false`; on x86-64 FGCZ Linux servers `FragCast` runs natively.

---

## 6. Checklist Before Committing Changes

- [ ] **Runtime Python dependencies:** Any package imported inside `backend/app/` must be listed under `[project].dependencies` in `backend/pyproject.toml` (not only under `[project.optional-dependencies].dev`), and `backend/uv.lock` kept in sync (`uv lock`).
- [ ] **Frontend typecheck & bundle:** `npm run build --prefix frontend` exits `0` with zero TypeScript errors.
- [ ] **Backend & equivalence tests:** `pytest` in `backend/` passes 100% (`17 passed, 1 skipped`).
- [ ] **Git hygiene:** Never commit `FragPipe-*.zip`, `sample_data/`, `jobs_workspace/`, `databases_workspace/`, or local user activation toggles in `docker-compose.yml` (`FRAGPIPE_ENABLE_DOCKER_EXEC` stays `0` on `main` so fresh clones boot cleanly without the 1.3 GB worker image).
