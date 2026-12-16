# FragPipe-in-Browser (`fragpipe-web` for FGCZ B-Fabric)

A browser-native re-implementation of the **[Nesvilab FragPipe](https://github.com/Nesvilab/FragPipe) (v24.0)** graphical user interface built with **TypeScript (React 19 + Vite + Tailwind CSS)** and a **Python (FastAPI) workflow engine**, designed to run as an external LIMS web application inside **B-Fabric** at the Functional Genomics Center Zurich (FGCZ).

Instead of requiring users to connect via Remote Desktop to a shared Windows server, scientists configure their proteomics search and quantification parameters directly in the browser with the **same 17-tab layout and 78 official workflow presets** as desktop FragPipe. The Python backend serializes FragPipe-compatible `fragpipe.workflow`, `fragpipe-files.fp-manifest`, and TMT `annotation.txt` files, executes **upstream `fragpipe --headless`** inside a Linux Docker container (invoking the exact Java/C++/Mono/.NET/Python tools), and stages the generated results back to **B-Fabric** as an MD5-verified Workunit.

---

## Table of Contents

1. [Highlights](#highlights)
2. [Quickstart — Fire It Up in 1 Minute (Docker Compose)](#1-quickstart--fire-it-up-in-1-minute-docker-compose)
3. [Quickstart — Local Development (Without Docker)](#2-quickstart--local-development-without-docker)
4. [First Steps in the Browser UI](#3-first-steps-in-the-browser-ui)
5. [Building the Headless FragPipe v24.0 Worker Image & Licensed Tools](#4-building-the-headless-fragpipe-v240-worker-image--licensed-tools)
6. [FGCZ Production Deployment & B-Fabric LIMS Integration](#5-fgcz-production-deployment--b-fabric-lims-integration)
7. [Environment Variables Reference](#6-environment-variables-reference)
8. [Automated Tests & GUI-vs-Docker Equivalence Verification](#7-automated-tests--gui-vs-docker-equivalence-verification)
9. [Repository Structure](#8-repository-structure)

---

## Highlights

- **All 17 FragPipe v24.0 GUI Tabs:** `Config`, `Workflow`, `DIA Pseudo MS2`, `Database`, `MSFragger`, `Validation`, `PTMs`, `Glyco`, `Quant (MS1)`, `Quant (Isobaric)`, `Spec Lib`, `Transfer Learning`, `Quant (DIA)`, `Skyline`, `Run`, `Batch`, and `Downstream`.
- **78 Official FragPipe `.workflow` Presets & 414 Indexed Keys:** Selecting any preset (`LFQ-MBR`, `Basic-Search`, `DIA_SpecLib_Quant`, `DIA_SpecLib_Quant_diaPASEF`, `TMT10`, `TMT16`, `TMT35`, `Open`, `Mass-Offset-CommonPTMs`, `glyco-N-HCD`, `Nonspecific-HLA`, `FPOP`, etc.) immediately configures all workflow-dependent parameters across every tab, backed by lossless Java `.properties` round-trip tests.
- **FASTA Database Builder & UniProt Downloader (`Database` Tab):**
  - Upload a **local FASTA file** (`.fasta`, `.fas`, `.fa`, `.gz`) or point to an existing server file, or
  - Enter any **UniProt identifier** (Proteome ID like `UP000005640`, NCBI Taxonomy ID like `9606`, or Protein Accessions like `P02768,P04406`) to stream directly from UniProt (`Reviewed` / `Isoforms` toggles) and automatically append official Philosopher contaminants (`contam_` prefix: 118 cRAP or 381 Universal), optional Biognosys iRT, and exact reversed decoys (`rev_` prefix, `seq[::-1]`).
- **Domain-Specific FragPipe Editors:**
  - **LC-MS Manifest Builder (`.fp-manifest`)** with batch Experiment / Bioreplicate / DataType assignment (`DDA`, `DDA+`, `DIA`, `GPF-DIA`, `DIA-Quant`, `DIA-Lib`) and FragPipe path/character validation (`InputLcmsFile.java`).
  - **MSFragger Variable & Fixed Modifications Tables** (`Mod.java` codec) + 22 official digestion enzymes (`enzyme-defs-supported.txt`) with auto-synced cleavage rules.
  - **TMT / iTRAQ Channel Annotation Editor** (`QuantLabel.java`) generating `<experiment>/annotation.txt`.
  - **Transparent Pipeline DAG & Live Console (`Run` Tab):** Real-time Server-Sent Events (SSE) log stream alongside a live preview of `fragpipe.workflow`, `fragpipe-files.fp-manifest`, `docker run` CLI, and underlying Java/CLI tool steps.
- **B-Fabric LIMS Lifecycle:** Reads `?token=...&containerId=...` URL parameters, imports staged project LC-MS runs & FGCZ reference proteomes, and stages completed outputs back to B-Fabric as a Workunit + MD5-checksummed Resources (`bfabricPy` live hook + built-in mock mode for standalone exploration).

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
docker build -f docker/Dockerfile.web -t fgcz/fragpipe-web:latest .

docker run --rm -p 8000:8000 \
  -v "$(pwd)/jobs_workspace:/app/jobs_workspace" \
  -v "$(pwd)/databases_workspace:/app/databases_workspace" \
  fgcz/fragpipe-web:latest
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
   Select any of the 78 official presets (e.g. `LFQ-MBR`, `DIA_SpecLib_Quant_diaPASEF`, `TMT16`, `Open`, `LFQ-phospho`). All parameters across all 17 tabs update immediately, and the **Configured Parameters by Tab** summary shows every tool and setting activated by that preset.
2. **Assign LC-MS Files (`Workflow` tab):**
   Load staged B-Fabric project runs (or add custom container paths / import an existing `.fp-manifest`), then use **Consecutive** or **Set All** to assign Experiment names, Bioreplicates, and Data Types (`DDA`, `DIA`, etc.).
3. **Select or Build a FASTA Database (`Database` tab):**
   - Pick a pre-staged FGCZ proteome, **or**
   - Upload a local `.fasta` / `.fasta.gz` file and click **Build Local FASTA with Decoys & Contaminants**, **or**
   - Pick a UniProt organism preset (e.g. `UP000005640` Human) or enter any Proteome ID / TaxID / Accession(s) and click **Download from UniProt & Add Decoys/Contaminants**.
4. **Review & Execute (`Run` tab):**
   Inspect the generated `fragpipe.workflow`, `fragpipe-files.fp-manifest`, `docker run` command, and step-by-step tool DAG. Click **Run FragPipe Workflow** to stream live logs and stage results back to B-Fabric (runs in simulation mode by default until `FRAGPIPE_ENABLE_DOCKER_EXEC=1` is enabled on a Docker host with the worker image below).

---

## 4. Building the Headless FragPipe v24.0 Worker Image & Licensed Tools

To run real proteomics searches inside Docker (rather than simulation mode), build the Linux headless worker image (`fgcz/fragpipe-headless:24.0`) from the repository root:

```bash
docker build --platform linux/amd64 \
  -f docker/Dockerfile.fragpipe-worker \
  -t fgcz/fragpipe-headless:24.0 .
```

> **Apple Silicon (M1/M2/M3/M4) Note:** Upstream FragPipe Linux binaries (`philosopher`, `percolator`, `mono`) are x86-64 (`linux/amd64`). `Dockerfile.fragpipe-worker` pins `--platform=linux/amd64` automatically — ensure Rosetta x86-64 emulation is enabled in Docker Desktop on macOS, or build directly on your x86-64 Linux compute server.

Verify the worker image:

```bash
docker run --rm --platform linux/amd64 fgcz/fragpipe-headless:24.0 \
  /fragpipe_bin/current/bin/fragpipe --headless --help
```

### Provisioning Licensed External Tools (`MSFragger`, `IonQuant`, `diaTracer`, `DIA-NN`)

Because **MSFragger**, **IonQuant**, and **diaTracer** require academic or commercial license acceptance from the University of Michigan, they are not bundled inside public FragPipe zip releases. Place the licensed tool folders on your Docker host (e.g., copied once from an existing FragPipe installation's `tools/` directory) under `/opt/fgcz/fragpipe_licensed_tools/`:

```text
/opt/fgcz/fragpipe_licensed_tools/
├── MSFragger-4.2/
│   └── MSFragger-4.2.jar
├── IonQuant-1.11.9/
│   └── IonQuant-1.11.9.jar
└── diaTracer-1.2.2/
    └── diaTracer-1.2.2.jar
```

The backend mounts `/opt/fragpipe_tools:ro` into the worker container and passes `--config-tools-folder /opt/fragpipe_tools` to `fragpipe --headless`.

---

## 5. FGCZ Production Deployment & B-Fabric LIMS Integration

```mermaid
flowchart LR
    BF["B-Fabric LIMS\n(?token=...&containerId=...)"] --> UI["React 19 Browser GUI\n(17 FragPipe Tabs)"]
    UI <--> API["Python FastAPI Engine\n(.workflow / .fp-manifest / FASTA)"]
    API --> WORKER["Docker Worker\n(fgcz/fragpipe-headless:24.0)"]
    WORKER --> API
    API --> STAGE["B-Fabric Workunit &\nMD5 Resource Staging"]
```

1. **Enable `bfabricPy` in the web image:**
   In `docker-compose.yml`, set build arg `INSTALL_BFABRIC: "1"`.
2. **Enable live Docker worker execution & mounts:**
   In `docker-compose.yml`:
   - Set `BFABRIC_MODE=live` and `FRAGPIPE_ENABLE_DOCKER_EXEC=1`.
   - Uncomment the host volume mounts:
     - `/var/run/docker.sock:/var/run/docker.sock`
     - `/storage/bfabric:/data:ro`
     - `/storage/fasta_databases:/databases:ro`
     - `/opt/fgcz/fragpipe_licensed_tools:/opt/fragpipe_tools:ro`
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
| `FRAGPIPE_ENABLE_DOCKER_EXEC` | `0` | `0` uses high-fidelity DAG simulation; `1` launches real `docker run` headless jobs |
| `FRAGPIPE_DOCKER_IMAGE` | `fgcz/fragpipe-headless:24.0` | Headless FragPipe worker Docker image tag |
| `FRAGPIPE_CONTAINER_BIN` | `/fragpipe_bin/current/bin/fragpipe` | Path to `fragpipe` launcher inside worker container |
| `FRAGPIPE_TOOLS_FOLDER` | `/opt/fragpipe_tools` | Mounted folder containing licensed `MSFragger`, `IonQuant`, `diaTracer` JARs |
| `FRAGPIPE_DATA_MOUNT` | `/data` | Host LC-MS raw/mzML storage path mounted at `/data:ro` in worker |
| `FRAGPIPE_DB_MOUNT` | `/databases` | Host reference FASTA folder mounted at `/databases:ro` in worker |
| `FRAGPIPE_JOBS_DIR` | `./jobs_workspace` | Directory storing per-job `.workflow`, `.fp-manifest`, logs, and outputs |
| `FRAGPIPE_DB_WORKSPACE` | `./databases_workspace` | Directory storing user-uploaded & UniProt-downloaded FASTA databases |

---

## 7. Automated Tests & GUI-vs-Docker Equivalence Verification

Run the full backend unit and equivalence test suite (`17 passed`, covering all 78 official workflows, Swing reactive widget invariants, FASTA decoy/contaminant generation, UniProt downloader, and TSV result comparison):

```bash
cd backend
uv run pytest -v
```

To verify that a desktop FragPipe GUI run and a browser-generated Docker headless run produce equivalent `.workflow` configs, `.fp-manifest` files, and proteomics output tables (`combined_protein.tsv`, `combined_peptide.tsv`, `psm.tsv`, DIA-NN `report.pg_matrix.tsv`, or TMT-Integrator tables):

```bash
cd backend
uv run python scripts/verify_gui_vs_docker.py \
  --gui-dir /path/to/windows_gui_run \
  --docker-dir /path/to/docker_headless_run
```

---

## 8. Repository Structure

```text
fragPipe_inBrowser/
├── backend/
│   ├── app/
│   │   ├── core/
│   │   │   ├── workflows.py        # 78 preset loader, Java .properties codec, GUI invariants
│   │   │   ├── manifest.py         # .fp-manifest & TMT annotation.txt codec + CLI DAG builder
│   │   │   ├── fasta_manager.py    # Local FASTA & UniProt downloader + Philosopher contam_ & rev_ decoys
│   │   │   ├── docker_runner.py    # Async headless Docker / simulation runner + SSE log streaming
│   │   │   ├── bfabric_bridge.py   # B-Fabric session, resource reader & MD5 Workunit staging
│   │   │   └── equivalence.py      # 3-tier GUI-vs-Docker config & TSV Jaccard/R² comparator
│   │   ├── data/
│   │   │   ├── workflows/          # All 78 official FragPipe v24.0 .workflow templates
│   │   │   ├── fasta/              # Official Philosopher cRAP (118), Universal (381), and iRT FASTAs
│   │   │   ├── enzyme-defs-supported.txt
│   │   │   └── ui.translations
│   │   └── main.py                 # FastAPI REST + SSE endpoints & static SPA mount
│   ├── scripts/
│   │   └── verify_gui_vs_docker.py # Standalone CLI QA verification tool
│   ├── tests/                      # Pytest suite (workflow round-trip, equivalence, FASTA/UniProt)
│   └── pyproject.toml
├── frontend/
│   ├── src/
│   │   ├── components/             # 17 FragPipe tab views, Modification tables, Manifest & Run console
│   │   ├── App.tsx                 # Main application & B-Fabric project header
│   │   ├── api.ts                  # Typed REST client
│   │   └── types.ts
│   └── package.json
├── docker/
│   ├── Dockerfile.web              # Multi-stage Node 22 + Python 3.12 web app container
│   └── Dockerfile.fragpipe-worker  # Ubuntu 24.04 headless FragPipe v24.0 Linux worker container
└── docker-compose.yml
```
