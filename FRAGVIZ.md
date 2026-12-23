# Inspecting FragPipe-in-Browser Results in FragViz

FragPipe 25.0 bundles **FragViz (`0.6.10`)** (`tools/supporting/fragviz/`), a native desktop viewer (built with Rust and Tauri 2) for inspecting identifications, annotated MS/MS and MSBooster mirror plots, MS1 extracted ion chromatograms (XICs), DIA fragment-ion traces, and timsTOF ion-mobility views.

Because FragViz's interactive window is a native desktop application rather than an HTTP web server, it does not open directly inside a remote browser tab. Instead, FragPipe 25 includes **headless FragViz packaging and reporting modes**—already wired into the **Run** tab of **FragPipe in Browser** (`fragpipe-web`)—so a browser/server search on either **Linux** or **Windows** can be packaged into a portable `.fragviz` archive for desktop inspection.

---

## 1. Settings to Enable in `fragpipe-web` Before Starting a Run

Open the **Run** tab in the browser UI and locate the **FragViz** toolbar row:

| Control on **Run** tab | Workflow key | What it does | When to enable |
| --- | --- | --- | --- |
| *(Automatic — always runs)* | — | Runs `fragviz --summary` headlessly at the end of every search and writes **`output/fragpipe-report.pdf`** (ID counts, experimental design, mass calibration, Percolator weights, MSBooster plots, DIA/glyco summaries, per-run QC). | Always produced automatically. |
| **Save FragViz project** | `tab-run.save_fragviz_project` | Runs `fragviz --pack` at the end of the search to bundle all result tables, workflow parameters, and logs into a portable **`output.fragviz`** file inside the job's `output/` directory. | Enable whenever you want to open the session in desktop FragViz on another computer. |
| **Include raw data** | `tab-run.fragviz_project_include_raw` | Adds `--raw embed` to `fragviz --pack`, converting each run's reachable `.mzML` / `.mzBIN` spectra into FragViz's compact indexed **`.mzBIN`** format inside `output.fragviz` (and embedding Bruker **`.d`** folders for timsTOF ion-mobility views). | **Recommended** whenever you want full XICs, DIA fragment traces, and MS2 mirror plots offline without transferring raw/mzML files separately. |
| **Export matched fragments** *(+ **Annotation settings…**)* | `tab-run.export_matched_fragments` (`tab-run.annotate.*`) | Runs `fragviz --annotate` headlessly to write matched fragment-ion series, intensities, and mass errors directly into `psm.tsv`. | Optional—enable if downstream scripts or tables need fragment annotations inside `psm.tsv`. |

> **Storage note:** Checking **Include raw data** embeds converted spectra inside `output.fragviz`. For 1–2 runs this is very convenient to download directly in the browser; for large cohorts (e.g., many Orbitrap Astral DIA runs) the `.fragviz` archive can reach several gigabytes and is best retrieved via network/LIMS storage (such as B-Fabric staging or the server's `FRAGPIPE_JOBS_DIR`).

---

## 2. Raw File Formats: `.raw` vs `.mzML` vs Bruker `.d`

FragViz's own Rust spectrum reader natively reads **`.mzML`** and **`.mzBIN`** (plus **Bruker `.d`** for timsTOF 3D ion-mobility views). It does **not** directly read Thermo **`.raw`** binaries on its own.

Choose your workflow based on your input files:

| Input format in `fragpipe-web` | How to get fragment traces & XICs in FragViz | Why |
| --- | --- | --- |
| **Thermo `.raw`** | **For full XICs & fragment traces (especially library-free `DIA-PredLib` / `FragDIA`):** convert `.raw` to centroided **`.mzML`** (e.g. via `ThermoRawFileParser` or `msconvert`) and enable `Save FragViz project` + `Include raw data`.<br>**On bare `.raw`:** `output.fragviz` still packages all ID/quant tables and QC plots, and embeds spectra whenever a workflow step leaves `.mzML` / `.mzBIN` beside the run. | While `MSFragger` and `FragDIA` bundle `BatmassIoThermoServer` to search Thermo `.raw` directly on Windows and Linux, the `fragviz` packager itself only embeds `.mzML` and `.mzBIN` files (plus Bruker `.d`). In `DIA-PredLib` runs directly on `.raw`, no `.mzML`/`.mzBIN` is written, so raw traces stay unembedded unless `.mzML` inputs are used. |
| **`.mzML`** | **Option A (self-contained):** Check `Save FragViz project` + `Include raw data` -> single `output.fragviz` file.<br>**Option B (lightweight link):** Check `Save FragViz project` only (or copy `output/`) and keep the `.mzML` files available locally. | FragViz reads `.mzML` directly, so embedding is optional if you already have the `.mzML` files on your workstation or shared drive. |
| **Bruker timsTOF `.d`** | **Option A (self-contained):** Check `Save FragViz project` + `Include raw data` -> embeds `.mzBIN` spectra **and** the `.d` folder.<br>**Option B (linked):** Keep converted `.mzML` + `.d` accessible locally. | Embedding stores both `.mzBIN` and the `.d` bundle inside `output.fragviz` so ion-mobility views work without path relinking. |

---

## 3. Platform Compatibility (Server Generation vs. Client Viewing)

| Stage | Platform | Support & Notes |
| --- | --- | --- |
| **Generating `fragpipe-report.pdf` & `output.fragviz` on the server** | **Linux (`x86_64`) & Windows (`x86_64`)** | Fully supported in both the Linux Docker worker (`fragpipe-headless:25.0`) and native Windows/Linux runs. On Linux, `fragviz-linux-x86_64` links **only standard `glibc`** (zero X11, Wayland, GTK, or WebKit dependencies on SLURM nodes or containers), and `.fragviz` archives are cross-platform. |
| **Viewing `output/fragpipe-report.pdf`** | **macOS, Windows, Linux** | Standard multi-page PDF QC summary—opens natively in any PDF viewer or browser with zero installation. |
| **Interactive `.fragviz` desktop GUI** | **Windows (`x86_64`) & Linux (`x86_64`)** | Official FragPipe 25.0 currently distributes the interactive FragViz GUI (`fragviz-windows-x86_64.exe` and `fragviz-gui-linux-x86_64`, requiring GTK 3 + WebKitGTK 4.1 on Linux) for Windows and Linux only. **macOS users** (no native `.dmg`/`.app` yet) can inspect `fragpipe-report.pdf` natively, open `.fragviz` on a Windows PC or Windows/Linux VM (Parallels/UTM), or access a browser-streamed Linux `fragviz-gui` session (e.g. behind ShinyProxy). |

---

## 4. Opening the Session in Desktop FragViz

1. **Get FragViz on your workstation/laptop:**
   - FragViz is included inside any desktop **FragPipe 25.0** installation (`<FragPipe-25.0>/tools/supporting/fragviz/`), and can be opened either from FragPipe (**Run -> Open FragViz**) or by launching the `fragviz` executable directly.
2. **Retrieve the job output from `fragpipe-web`:**
   - **If `Save FragViz project` + `Include raw data` were enabled:** Download **`output/output.fragviz`** from the job's **Output files** list on the **Run** tab (or copy it from `<FRAGPIPE_JOBS_DIR>/<job_id>/output/output.fragviz`). No other files are needed.
   - **If raw data was not embedded:** Copy `output.fragviz` (or the whole `output/` folder) together with the corresponding `.mzML` (and `.d`, if timsTOF) files.
3. **Open in FragViz:**
   - Open `output.fragviz` (or the `output/` directory) in FragViz.
   - If raw data was **embedded**, all tabs—**Summary**, **Results** (annotated MS2 & predicted mirror plots), **DIA Results** (precursor & fragment elution traces), and **XIC across samples**—work immediately.
   - If raw data was **linked** and the server paths (`/data/...` or `D:\...`) differ from your local computer, use **File -> Open Raw Files** inside FragViz to relink the local `.mzML` / `.d` files.

---

## 5. Packaging or Exporting an Existing Run Afterward (CLI)

If a search already finished **without** `Save FragViz project` enabled—and `.mzML` files (or `.d` + `.mzML`) are still available—you can package or export spectra headlessly afterwards using the bundled `fragviz` binary (no GUI display required):

### Package an existing `output/` folder into a self-contained `.fragviz` archive
- **Windows Server (PowerShell):**
  ```powershell
  D:\Software\FragPipe_versions\FP25\FragPipe-25.0\tools\supporting\fragviz\windows\fragviz-windows-x86_64.exe `
    --pack "D:\Software\FragPipe_in_Browser\jobs_workspace\<job_id>\output" `
    --out "D:\Software\FragPipe_in_Browser\jobs_workspace\<job_id>\session.fragviz" `
    --raw embed --overwrite
  ```
- **Linux / Docker worker:**
  ```sh
  /fragpipe_bin/current/tools/supporting/fragviz/linux/fragviz-linux-x86_64 \
    --pack /job/output \
    --out /job/session.fragviz \
    --raw embed --overwrite
  ```

### Render annotated PSM / peptide / protein spectra directly to SVG or PNG (headless)
```sh
fragviz --export-spectra <result_folder_or_project.fragviz> \
  --peptides "PEPTIDEK" \
  --format svg \
  --out ./exported_spectra
```
