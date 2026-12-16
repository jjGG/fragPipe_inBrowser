# FragPipe-in-Browser (`fragpipe-web` for FGCZ B-Fabric)

A browser-native re-implementation of the **[Nesvilab FragPipe](https://github.com/Nesvilab/FragPipe) (v24.0)** graphical user interface built with **TypeScript (React + Vite + Tailwind CSS)** and a **Python (FastAPI) workflow engine**, designed to run as an external LIMS web application inside **B-Fabric** at the Functional Genomics Center Zurich (FGCZ).

Instead of requiring scientists to connect via Remote Desktop to a shared Windows server, users configure their proteomics search and quantification parameters in the browser with the **exact same 17-tab structure and 78 official workflow presets** as desktop FragPipe. The Python backend serializes byte-compatible `fragpipe.workflow`, `fragpipe-files.fp-manifest`, and TMT `annotation.txt` files, runs **upstream `fragpipe --headless`** inside a Linux Docker container (invoking the exact Java/C++/Mono/Python tools: MSFragger, MSBooster, Percolator, PeptideProphet, ProteinProphet, Philosopher, PTM-Shepherd, IonQuant, TMT-Integrator, EasyPQP, DIA-NN, diaTracer, DIA-Umpire), and stages the generated reports back to **B-Fabric** as an MD5-verified Workunit.

---

## Highlights

- **All 17 FragPipe v24.0 GUI Tabs:** `Config`, `Workflow`, `DIA Pseudo MS2`, `Database`, `MSFragger`, `Validation`, `PTMs`, `Glyco`, `Quant (MS1)`, `Quant (Isobaric)`, `Spec Lib`, `Transfer Learning`, `Quant (DIA)`, `Skyline`, `Run`, `Batch`, and `Downstream`.
- **78 Official FragPipe `.workflow` Presets & 414 Indexed Keys:** Lossless Java `.properties` parser/serializer verified by automated round-trip tests across all 78 official templates (`LFQ-MBR`, `Basic-Search`, `DIA_SpecLib_Quant`, `DIA_SpecLib_Quant_diaPASEF`, `TMT10`, `TMT16`, `TMT35`, `Open`, `Mass-Offset-CommonPTMs`, `glyco-N-HCD`, `Nonspecific-HLA`, `FPOP`, etc.).
- **Domain-Specific FragPipe Editors:**
  - **FASTA Database Builder & UniProt Downloader (`Database` tab):** Upload any local FASTA (`.fasta`, `.fa`, `.fas`, `.gz`) or specify a UniProt identifier (Proteome ID like `UP000005640`, Taxonomy ID like `9606`, or Protein Accessions like `P02768,P04406`) to automatically download sequences and append official Philosopher contaminants (`contam_` prefix, cRAP 118 or Universal 381) + Biognosys iRT + exact reversed decoys (`rev_` prefix, `seq[::-1]`).
  - Interactive **LC-MS Manifest Builder (`.fp-manifest`)** with FragPipe's batch Experiment/Bioreplicate/DataType helpers and filename validation rules (`InputLcmsFile.java`).
  - Interactive **MSFragger Variable & Fixed Modifications Tables** (`Mod.java` codec) + 22 official digestion enzymes (`enzyme-defs-supported.txt`) with auto-synced cut/no-cut rules.
  - Interactive **TMT / iTRAQ Channel Sample Annotation Editor** (`QuantLabel.java`) generating `<experiment>/annotation.txt`.
  - **Transparent Pipeline DAG & Live Console:** Real-time Server-Sent Events (SSE) log console alongside an inspector showing the generated `.workflow`, `.fp-manifest`, `docker run` CLI, and underlying Java/CLI tool invocations.
- **B-Fabric LIMS Lifecycle:** Reads `?token=...&containerId=...` URL context, imports staged container LC-MS runs & FGCZ curated FASTA databases (with `rev_` decoys), and registers completed outputs back to B-Fabric as a Workunit + MD5-checksummed Resources (`bfabricPy` live hook + built-in mock mode for standalone dev).

---

## Quickstart (Local Development)

### 1. Start the Python FastAPI Engine
```bash
cd backend
uv sync --extra dev
uv run uvicorn app.main:app --reload --port 8000
```

### 2. Start the TypeScript Browser GUI (or serve compiled `frontend/dist` directly from port 8000)
```bash
cd frontend
npm install
npm run dev
```
Open **http://localhost:5173** (or **http://localhost:8000** after running `npm run build` in `frontend/`).

### 3. Run Automated Tests
```bash
cd backend
uv run pytest -v
```

---

## Production Deployment at FGCZ (Docker + B-Fabric)

1. **Build the Headless FragPipe Worker Image:**
   ```bash
   docker build -f docker/Dockerfile.fragpipe-worker -t fgcz/fragpipe-headless:24.0 .
   ```
2. **Mount Licensed External Binaries:**
   Place institutional licensed `MSFragger-*.jar`, `IonQuant-*.jar`, and `diaTracer-*.jar` (and `diann` if used) on the host in `/opt/fgcz/fragpipe_licensed_tools` and bind-mount to `/opt/fragpipe_tools:ro` (passed automatically via `--config-tools-folder /opt/fragpipe_tools`).
3. **Launch the Web Application Stack:**
   ```bash
   docker compose up --build -d
   ```
4. **Register in B-Fabric:**
   Register external web application URL `https://fragpipe.fgcz.uzh.ch/?token={token}&containerId={containerid}` and set `BFABRIC_MODE=live` and `FRAGPIPE_ENABLE_DOCKER_EXEC=1` in `docker-compose.yml`.
