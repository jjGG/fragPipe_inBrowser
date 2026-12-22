# FragPipe in Browser

Configure [FragPipe 25.0](https://github.com/Nesvilab/FragPipe/releases/tag/25.0) in a local browser, choose files on disk, and download job outputs. The web app includes 74 official presets. It can run independently for editing, preflight checks and simulation. Real analyses require the licensed Linux worker.

## Choose data and work folders

Create `.env` in the repository root using [.env.example](.env.example). Set an absolute path to the folder containing the LC-MS runs and FASTA files. On Docker Desktop, share this directory with Docker.

```dotenv
FRAGPIPE_DATA_DIR="/absolute/path/to/your/data"
```

If the setting is absent, the app uses `sample_data/`. The browser displays the host directory under **Config**. Inside the worker it appears as `/data`. Manifest entries can use relative paths, paths under `/data`, or absolute paths under the configured host directory. The picker skips symbolic links and hidden files.

Set `FRAGPIPE_JOBS_DIR` in `.env` to an absolute path for the work folder. It defaults to `jobs_workspace/` and appears under **Config**. The app saves manifests and job outputs there.

## Start the web app

From the project root, run either the local Python app or Docker Compose. Both serve [http://127.0.0.1:8000](http://127.0.0.1:8000). Restart the Python app or rerun Compose after changing `.env`.

### Python with uv

Use uv and Node.js 22. The first command creates the project `.venv` using the Python version in `.python-version`.

```sh
uv sync --frozen --group docs
npm ci --prefix frontend
npm run build --prefix frontend
uv run --frozen fragpipe-web
```

### Docker Compose

```sh
docker compose up -d --build
```

## Use the browser

The 14 tabs follow the FragPipe 25.0 desktop order. With the tab row focused, use the arrow keys to move between tabs or Home and End to jump to either end. On small screens, scroll the tab row horizontally. The bottom bar lets you search the current tab or switch to **Raw parameters**.

1. In **Workflow**, select a preset or upload a `.workflow` file. Click **Add files** to browse the folder. You can include subfolders, filter by filename and select several runs across folders. Bruker `.d` folders count as individual runs.
2. Check acquisition types, experiments and replicates. Use the buttons above the table to assign values to selected rows. With no selection, they apply to all rows matching the path filter. Use **Save as manifest** to browse the configured work folder, create a subfolder if needed and name a `.fp-manifest`. The picker remembers the last save folder. Click **Work folder** in the picker to return to the configured root. Use **Load manifest** to open a saved file.
3. Under **Database**, click **Choose FASTA**. You can use a plain FASTA directly or prepare a database from a compressed file, an upload or the optional UniProt download.
4. Review settings across the tabs. **Export workflow**, **Save as manifest** and the **Create/Edit** TMT annotation builder under **Quant -> DDA Isobaric** work without an engine (saving `*annotation.txt` directly into the plex folder on disk or downloading it). **Run** shows preflight messages, generated files and a pipeline preview. Choosing **Simulation** produces synthetic outputs. A Docker dry run invokes the real worker. See [FRAGVIZ.md](FRAGVIZ.md) for packaging browser runs into desktop **FragViz** projects.
5. The **Run** tab defaults to the last folder where you saved a manifest, or the configured work folder on first use. Use **Browse** to choose or create a different folder, and **Use manifest folder** to restore the default. Each analysis gets its own job subfolder in the selected location. Review the console and download individual results. Prepared FASTAs live in `databases_workspace/`. The job list and resume state last for the current server session.

## Enable real execution

Obtain `FragPipe-25.0-linux.zip` through the [FragPipe download page](https://fragpipe.info/fragpipe/) and place it in the repository root. The source archive lacks the bundled engines.

```sh
docker build --platform linux/amd64 -f docker/Dockerfile.fragpipe-worker -t fragpipe-headless:25.0 .
docker compose -f docker-compose.yml -f docker-compose.worker.yml up -d --build
```

When running the web app with uv instead, start it with `FRAGPIPE_ENABLE_DOCKER_EXEC=1 uv run --frozen fragpipe-web` after building the worker. Docker must be running. An optional `FRAGPIPE_TOOLS_FOLDER` on the host is mounted at `/opt/diann` for DIA-NN.

On Windows (including Windows Server machines without WSL2 or Docker Desktop) or Linux hosts with a native FragPipe 25.0 installation, set `FRAGPIPE_LOCAL_BIN` in `.env` to the installation directory or `bin/fragpipe.bat` (`bin/fragpipe` on Linux) and run `uv run --frozen fragpipe-web` (pass `--host 0.0.0.0` only on a trusted internal network to share the session across machines). The **Run** tab selects **Local FragPipe** automatically and executes `fragpipe --headless` directly against native host paths.

Keep the service on loopback and use trusted local workflows. The Compose override grants access to the Docker socket. The web service mounts the data read-only. The worker needs write access for intermediate files and FASTA indexes alongside the inputs. Use a writable working copy when original data must stay unchanged. The worker targets Linux x86-64 and some tools, particularly FragCast, may fail under Apple Silicon emulation.

## Development and verification

The editor uses Lit, TypeScript and Vite. Tabulator loads when you add files and CodeMirror loads for previews. The typed Python package follows the [FGCZ Python project template](https://github.com/fgcz/fgcz_python_project_template). After installing dependencies, run the same checks as CI.

```sh
(cd frontend && npx playwright install chromium)
npm run verify --prefix frontend
uv run --no-sync pre-commit run --hook-stage pre-commit --all-files
uv run --no-sync pre-commit run --hook-stage pre-push --all-files
```

The UI tests replay checked-in [FragPipe 25.0 Swing captures](tests/fixtures/fragpipe/25.0/) without Java or analysis engines. To refresh the reference, follow the [capture instructions](docs/index.md). No worker or licensed distribution is needed for capture.

For a local test run, build the frontend first, then run `uv run --frozen pytest --cov --cov-branch`. The pre-push checks also build the frontend, verify changed-line coverage, inspect the wheel and build the documentation. See the [compatibility checks and desktop differences](docs/index.md) before comparing results.
