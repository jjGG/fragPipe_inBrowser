# FragPipe-in-Browser (`fragpipe-web` for FGCZ B-Fabric — FragPipe v25.0)

A browser-native re-implementation of the **[Nesvilab FragPipe](https://github.com/Nesvilab/FragPipe) (v25.0)** graphical user interface built with **TypeScript (React 19 + Vite + Tailwind CSS)** and a **Python (FastAPI) workflow engine**, designed to run as an external LIMS web application inside **B-Fabric** at the Functional Genomics Center Zurich (FGCZ).

Instead of requiring users to connect via Remote Desktop to a shared Windows server, scientists configure their proteomics search, de novo sequencing, spectral library building, and quantification parameters directly in the browser with the **same consolidated 14-tab layout and 74 official v25.0 workflow presets** as desktop FragPipe v25.0. The Python backend serializes FragPipe-compatible `fragpipe.workflow`, `fragpipe-files.fp-manifest`, and TMT `annotation.txt` files, executes **upstream `fragpipe --headless`** inside a Linux Docker container (requiring **zero Python or Mono** in v25.0), and stages the generated results back to **B-Fabric** as an MD5-verified Workunit.

> **Version note:** Commit tag `v0.1.0-fragpipe24` preserves the initial FragPipe v24.0 baseline; `main` targets **FragPipe v25.0** (with automatic migration when importing legacy v24 `.workflow` files).

---

## Table of Contents

1. [What's New in FragPipe v25.0 Support](#whats-new-in-fragpipe-v250-support)
2. [Quickstart — Fire It Up in 1 Minute (Docker Compose)](#1-quickstart--fire-it-up-in-1-minute-docker-compose)
3. [Quickstart — Local Development (Without Docker)](#2-quickstart--local-development-without-docker)
4. [First Steps in the Browser UI](#3-first-steps-in-the-browser-ui)
5. [Building the Headless FragPipe v25.0 Worker Image](#4-building-the-headless-fragpipe-v250-worker-image)
6. [FGCZ Production Deployment & B-Fabric LIMS Integration](#5-fgcz-production-deployment--b-fabric-lims-integration)
7. [Environment Variables Reference](#6-environment-variables-reference)
8. [Automated Tests & GUI-vs-Docker Equivalence Verification](#7-automated-tests--gui-vs-docker-equivalence-verification)
9. [Repository Structure](#8-repository-structure)

---

## What's New in FragPipe v25.0 Support

- **All 14 Consolidated FragPipe v25.0 GUI Tabs:**
  `Config`, `Workflow`, `DIA Pseudo MS2`, `Database`, `MSFragger`, `Validation`, `De Novo`, `Glyco`, `Library Builder`, `Quant`, `Skyline`, `Special Reports`, `Run`, and `Downstream`.
- **74 Official FragPipe v25.0 `.workflow` Presets & 500 Indexed Keys:**
  Includes the new v25.0 DIA & HLA presets (`DIA-PredLib`, `DIA-EmpLib`, `DIA-EmpLib_Phospho`, `DIA-TL-PredLib_Phospho`, `DIA-EmpLib_Ubiq`, `MultiplexedDIA-EmpLib`, `MultiplexedDIA-TL-PredLib`, `Nonspecific-HLA_DIA`, `Nonspecific-HLA-denovo`, `TMT35-Astral-HR`, `HiP-Frag`, `chemprot-ABPP-*`, etc.), ordered identically to `TabWorkflow.orderBuiltInWorkflows()`.
- **Full Coverage of New Native Rust / Java Engines in v25.0:**
  - **FragDIA 0.13.0** (2-pass library refinement, hybrid MS1+MS2 quantification, and plexDIA for SILAC / mTRAQ / Dimethyl) alongside optional external **DIA-NN (1.8.2–2.7) + FragReporter 1.2.1**.
  - **FragCast 0.11.1** (local Rust deep-learning RT / MS2 / IM predictor inside MSBooster 1.18, project-specific Transfer Learning, and whole-FASTA `.parquet` Predicted Library generation) + **FragSpecLib 0.8.1** (Rust replacement for Python EasyPQP).
  - **FragNovo 0.10.0** (`De Novo` tab: CPU-native Transformer de novo sequencing, 6 pretrained DDA/DIA/PASEF/HLA models, LoRA fine-tuning, and `psm.tsv` merging).
  - **PTMProphet-rs 0.2.3** (Rust site localization), **diaTracer 3.1.5** (5x faster Rust pseudo-MS2 automatically triggered on Bruker `.d` DIA files), **FragMeta 1.1.4** (Rust two-pass metaproteomics), **GlycoShepherd 0.3.3** + **GlycoReporter 0.3.2**, **FPOP-Reporter 0.3.1**, **MSFragger 4.5** + **FragDbSplitter 1.0.12**, **IonQuant 1.17.3**, **TMT-Integrator 6.4.2** (Orbitrap Astral `ZOOM-HR` & MS1+Isobaric **Hyperplexing**), **FragViz 0.6.10** (`fragpipe-report.pdf` & `.fragviz`), and **`--resume`** checkpoint recovery.
- **FASTA Database Builder & UniProt Downloader (`Database` Tab):**
  Upload a local FASTA (`.fasta`, `.fas`, `.fa`, `.gz`) or download directly by **UniProt Proteome ID** (`UP000005640`), **NCBI Taxonomy ID** (`9606`), or **Accessions** (`P02768,P04406`), automatically appending official Philosopher contaminants (`contam_` prefix: 118 cRAP or 381 Universal), Biognosys / Pierce iRT, and reversed decoys (`rev_` prefix).
- **Simplified Linux Worker Container:**
  Python and Mono are **no longer required** on Linux in FragPipe v25.0 — Thermo `.raw` (via RawFileReader 8.0.42) and Bruker `.d` files are read natively on Ubuntu 24.04 (`glibc >= 2.28`) with OpenJDK 17, and all 6 core engines (`MSFragger`, `IonQuant`, `diaTracer`, `FragDIA`, `FragCast`, `FragNovo`) come bundled inside `FragPipe-25.0-linux.zip`.

---

## 1. Quickstart — Fire It Up in 1 Minute (Docker Compose)

The fastest way to launch the complete web application (compiled React UI + FastAPI backend in simulation & B-Fabric mock mode, with live UniProt FASTA download and local FASTA decoy/contaminant generation working out of the box):

```bash
git clone https://github.com/jjGG/fragPipe_inBrowser.git
cd fragPipe_inBrowser

docker compose up --build
```

Then open **http://localhost:8000** in your browser.

- Run `docker compose up --build -d` to run in the background, and `docker compose down` to stop.
- Generated job bundles (`fragpipe.workflow`, `fragpipe-files.fp-manifest`, logs, TSVs) persist in `./jobs_workspace/`, and prepared/downloaded FASTA databases persist in `./databases_workspace/`.

<details>
<summary><strong>Alternative: Build and run the web image with plain <code>docker</code> commands</strong></summary>

```bash
docker build -f docker/Dockerfile.web -t fgcz/fragpipe-web:25.0 .

docker run --rm -p 8000:8000 \
  -v "$(pwd)/jobs_workspace:/app/jobs_workspace" \
  -v "$(pwd)/databases_workspace:/app/databases_workspace" \
  fgcz/fragpipe-web:25.0
```
</details>

---

## 2. Quickstart — Local Development (Without Docker)

**Prerequisites:** Python `>= 3.11`, [`uv`](https://docs.astral.sh/uv/) (or `pip`), and Node.js `>= 20` with `npm`.

### Option A: Single-Port Mode (FastAPI serves both API and compiled UI on `:8000`)

```bash
git clone https://github.com/jjGG/fragPipe_inBrowser.git
cd fragPipe_inBrowser

# 1. Build the frontend bundle once into frontend/dist
cd frontend
npm install
npm run build
cd ..

# 2. Install Python dependencies & start FastAPI
cd backend
uv sync --extra dev
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Open **http://localhost:8000**.

*(Tip: if `uv sync` picks up a broken Conda Python shim on macOS, pass an explicit interpreter once, e.g. `uv sync --python /opt/homebrew/bin/python3 --extra dev`.)*

### Option B: Hot-Reload Dev Mode (Frontend Vite HMR on `:5173` + FastAPI on `:8000`)

Run in **two terminals**:

```bash
# Terminal 1 — Python FastAPI backend (auto-reloads on Python edits)
cd backend
uv sync --extra dev
uv run uvicorn app.main:app --reload --port 8000
```

```bash
# Terminal 2 — Vite TypeScript/React dev server (proxies /api -> localhost:8000)
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173**.

---

## 3. First Steps in the Browser UI

1. **Choose a Workflow Preset (`Workflow` tab):**
   Select any of the 74 official FragPipe v25.0 presets (e.g. `LFQ-MBR`, `DIA-PredLib`, `DIA-EmpLib`, `TMT35-Astral-HR`, `Nonspecific-HLA-denovo`, `Open`, `LFQ-phospho`). All parameters across all 14 tabs update immediately, and the **Configured Parameters by Tab** summary shows every tool and setting activated by that preset.
2. **Assign LC-MS Files (`Workflow` tab):**
   Load staged B-Fabric project runs (or add custom container paths / import an existing `.fp-manifest`), then use **Consecutive** or **Set All** to assign Experiment names, Bioreplicates, and Data Types (`DDA`, `DDA+`, `DIA`, `GPF-DIA`, `DIA-Quant`, `DIA-Lib`). Bruker `.d` files are detected automatically — no manual Regular MS / IM-MS toggle is needed in v25.0.
3. **Select or Build a FASTA Database (`Database` tab):**
   - Pick a pre-staged FGCZ proteome, **or**
   - Upload a local `.fasta` / `.fasta.gz` file and click **Build Local FASTA with Decoys & Contaminants**, **or**
   - Pick a UniProt organism preset (e.g. `UP000005640` Human) or enter any Proteome ID / TaxID / Accession(s) and click **Download from UniProt & Add Decoys/Contaminants**.
4. **Review & Execute (`Run` tab):**
   Inspect the generated `fragpipe.workflow`, `fragpipe-files.fp-manifest`, `docker run` command (with optional `--resume`), and step-by-step tool DAG. Click **Run FragPipe Workflow** to stream live logs, monitor the **Run Queue & Workunits** sub-tab, and stage results back to B-Fabric.

---

## 4. Building the Headless FragPipe v25.0 Worker Image

Starting in **FragPipe v25.0**, all 6 core engines (`MSFragger 4.5`, `IonQuant 1.17.3`, `diaTracer 3.1.5`, `FragDIA 0.13.0`, `FragCast 0.11.1`, and `FragNovo 0.10.0`) are **bundled directly inside `FragPipe-25.0-linux.zip`**, which is downloaded from **[fragpipe.info/fragpipe](https://fragpipe.info/fragpipe/)** after accepting the academic or institutional license.

1. Download **`FragPipe-25.0-linux.zip`** from https://fragpipe.info/fragpipe/ into the root of this repository (`fragPipe_inBrowser/FragPipe-25.0-linux.zip`, ignored by `.gitignore`).
2. Build the headless Linux worker image (`fgcz/fragpipe-headless:25.0`) using Docker BuildKit (no Mono or Python layers required!):

```bash
docker build --platform linux/amd64 \
  -f docker/Dockerfile.fragpipe-worker \
  -t fgcz/fragpipe-headless:25.0 .
```

*(Alternatively, if FGCZ hosts the archive on an internal artifact server, build without a local file via `--build-arg FRAGPIPE_ZIP_URL=https://internal-mirror.fgcz.uzh.ch/FragPipe-25.0-linux.zip`.)*

> **Apple Silicon (M1/M2/M3/M4) Note:** Upstream FragPipe Linux binaries (`philosopher`, `percolator`, `fragdia`, `fragcast`, `fragnovo`, `diatracer`) are x86-64 (`linux/amd64`). `Dockerfile.fragpipe-worker` pins `--platform=linux/amd64` automatically — ensure Rosetta x86-64 emulation is enabled in Docker Desktop on macOS. Note that `FragCast` uses x86 AVX instructions unavailable under macOS Rosetta (`SIGILL` / exit code 132), so when running locally on an M-series Mac switch **Validation -> MSBooster Prediction Backend** to **`Koina Remote Server`** (or uncheck **Enable MSBooster**); on x86-64 Linux servers `FragCast` runs natively.

Verify the worker image:

```bash
docker run --rm --platform linux/amd64 fgcz/fragpipe-headless:25.0 \
  /fragpipe_bin/current/bin/fragpipe --headless --help
```

*(Optional: Because `FragDIA` is bundled in v25.0, no external tools folder is required! Only mount `/opt/fgcz/diann:/opt/diann:ro` if a user explicitly switches the `Quant -> DIA` radio button from `FragDIA` to external `DIA-NN`.)*

---

## 5. FGCZ Production Deployment & B-Fabric LIMS Integration

```mermaid
flowchart LR
    BF["B-Fabric LIMS\n(?token=...&containerId=...)"] --> UI["React 19 Browser GUI\n(14 FragPipe v25.0 Tabs)"]
    UI <--> API["Python FastAPI Engine\n(.workflow / .fp-manifest / FASTA)"]
    API --> WORKER["Docker Worker\n(fgcz/fragpipe-headless:25.0)"]
    WORKER --> API
    API --> STAGE["B-Fabric Workunit &\nMD5 Resource Staging"]
```

1. **Enable `bfabricPy` in the web image:**
   In `docker-compose.yml`, set build arg `INSTALL_BFABRIC: "1"`.
2. **Enable live Docker worker execution & mounts:**
   In `docker-compose.yml`:
   - Set `BFABRIC_MODE=live` and `FRAGPIPE_ENABLE_DOCKER_EXEC=1`.
   - Uncomment `/var/run/docker.sock:/var/run/docker.sock` and configure `FRAGPIPE_DATA_MOUNT` (e.g. `/storage/bfabric`) and `FRAGPIPE_DB_MOUNT` (e.g. `/storage/fasta_databases`). Note that MSFragger writes temporary `.pepXML`/`.pin` files next to input LC-MS files before moving them to `/job/output` and caches `.pepindex` files alongside FASTA databases, so worker mounts are mounted read-write.
3. **Launch stack:**
   ```bash
   docker compose up --build -d
   ```
4. **Register External Application in B-Fabric:**
   Point the B-Fabric external web application URL to:
   ```text
   https://fragpipe.fgcz.uzh.ch/?token={token}&containerId={containerid}
   ```

---

## 6. Environment Variables Reference

| Variable | Default | Description |
|---|---|---|
| `BFABRIC_MODE` | `mock` | `mock` for standalone testing; `live` to call B-Fabric via `bfabricPy` |
| `BFABRIC_URL` | `https://fgcz-bfabric.uzh.ch/bfabric` | Target B-Fabric endpoint URL |
| `BFABRIC_STORAGE_ID` | `12` | B-Fabric storage ID used when registering output Resources |
| `BFABRIC_APP_ID` | `412` | B-Fabric application ID linked to created Workunits |
| `FRAGPIPE_ENABLE_DOCKER_EXEC` | `0` | `0` uses high-fidelity v25.0 DAG simulation; `1` launches real `docker run` headless jobs |
| `FRAGPIPE_DOCKER_IMAGE` | `fgcz/fragpipe-headless:25.0` | Headless FragPipe v25.0 worker Docker image tag |
| `FRAGPIPE_CONTAINER_BIN` | `/fragpipe_bin/current/bin/fragpipe` | Path to `fragpipe` launcher inside worker container |
| `FRAGPIPE_DATA_MOUNT` | `/data` | Host LC-MS raw/mzML/.d storage path mounted into worker container |
| `FRAGPIPE_DB_MOUNT` | `/databases` | Host reference FASTA folder mounted into worker container |
| `FRAGPIPE_JOBS_DIR` | `./jobs_workspace` | Directory storing per-job `.workflow`, `.fp-manifest`, logs, and `output/` |
| `FRAGPIPE_DB_WORKSPACE` | `./databases_workspace` | Directory storing user-uploaded & UniProt-downloaded FASTA databases |
| `FRAGPIPE_HOST_JOBS_DIR` | *(empty)* | Host path to `jobs_workspace` when `fragpipe-web` spawns sibling worker containers via `/var/run/docker.sock` |
| `FRAGPIPE_HOST_DB_WORKSPACE` | *(empty)* | Host path to `databases_workspace` for sibling worker container bind mounts |

---

## 7. Automated Tests & GUI-vs-Docker Equivalence Verification

Run the full backend unit and equivalence test suite (covering all 74 official FragPipe v25.0 workflows, v24-to-v25 legacy workflow import migration, `TabQuant` single-step invariants, FASTA decoy/contaminant generation, UniProt downloader, and TSV result comparison):

```bash
cd backend
uv run pytest -v
```

To verify that a desktop FragPipe v25.0 GUI run and a browser-generated Docker headless run produce equivalent `.workflow` configs, `.fp-manifest` files, and proteomics output tables (`combined_protein.tsv`, `combined_peptide.tsv`, `psm.tsv`, FragDIA `dia-quant-output/fragdia_protein.tsv`, DIA-NN `report.pg_matrix.tsv`, or TMT-Integrator tables):

```bash
cd backend
uv run python scripts/verify_gui_vs_docker.py \
  --gui-workflow /path/to/desktop_gui_run/fragpipe.workflow \
  --web-workflow /path/to/docker_headless_run/fragpipe.workflow \
  --gui-results /path/to/desktop_gui_run \
  --docker-results /path/to/docker_headless_run
```

---

## 8. Repository Structure

```text
fragPipe_inBrowser/
├── backend/
│   ├── app/
│   │   ├── core/
│   │   │   ├── workflows.py        # 74 v25.0 preset loader, Java .properties codec, TabQuant/v25 invariants
│   │   │   ├── manifest.py         # .fp-manifest & TMT annotation.txt codec + v25.0 CLI DAG builder
│   │   │   ├── fasta_manager.py    # Local FASTA & UniProt downloader + Philosopher contam_ & rev_ decoys
│   │   │   ├── docker_runner.py    # Async headless Docker / simulation runner (--resume) + SSE streaming
│   │   │   ├── bfabric_bridge.py   # B-Fabric session, resource reader & MD5 Workunit staging
│   │   │   └── equivalence.py      # 3-tier GUI-vs-Docker config & TSV Jaccard/R² comparator
│   │   ├── data/
│   │   │   ├── workflows/          # All 74 official FragPipe v25.0 .workflow templates
│   │   │   ├── fasta/              # Philosopher cRAP (118), Universal (381), Biognosys & Pierce iRT FASTAs
│   │   │   ├── enzyme-defs-supported.txt # 23 official enzymes (including HTA)
│   │   │   └── ui.translations     # Official FragPipe v25.0 UI <-> .workflow value mappings
│   │   └── main.py                 # FastAPI REST + SSE endpoints & static SPA mount
│   ├── scripts/
│   │   └── verify_gui_vs_docker.py # Standalone CLI QA verification tool
│   ├── tests/                      # Pytest suite (v25 workflow round-trip, equivalence, FASTA/UniProt)
│   └── pyproject.toml
├── frontend/
│   ├── src/
│   │   ├── components/             # 14 FragPipe v25.0 tab views, Mod tables, Manifest & Run console
│   │   ├── App.tsx                 # Main application & B-Fabric project header
│   │   ├── api.ts                  # Typed REST client
│   │   └── types.ts
│   └── package.json
├── docker/
│   ├── Dockerfile.web              # Multi-stage Node 22 + Python 3.12 web app container
│   └── Dockerfile.fragpipe-worker  # Ubuntu 24.04 headless FragPipe v25.0 Linux worker (no Mono/Python)
└── docker-compose.yml
```
