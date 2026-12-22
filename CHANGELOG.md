# Changelog

## Unreleased

- Add a **Create/Edit** TMT channel annotation dialog under **Quant -> DDA Isobaric** with `Condition_Replicate` auto-numbering, `Bridge`/`NA` helpers, FragPipe 25 validation, and direct `*annotation.txt` writing into each plex's LC-MS folder, plus [FRAGVIZ.md](FRAGVIZ.md) documentation.
- Support native local FragPipe 25.0 execution (`FRAGPIPE_LOCAL_BIN`, including Windows `fragpipe.bat --headless` with automatic bundled `jre` Java 17 selection) alongside the Linux Docker worker and simulation mode, fix `/data` virtual path resolution on Windows Python 3.12, and add `--host` to the `fragpipe-web` CLI.
- Browse and create subfolders in the configured work folder when saving a manifest. Remember the last save folder and show the saved path in the browser.
- Choose a job output folder on the Run tab. New jobs default to the last manifest save folder, and resumed jobs use their original directory.
- Restore FragPipe 25.0's top tabs, icons, compact settings panels and LC-MS assignment controls. Keep preset favorites, file filtering, raw parameters and generated-file previews available in the browser.
- Migrate the editor to Lit and strict TypeScript, with a sortable Tabulator manifest and CodeMirror previews.
- Check downloaded workflows, manifests and TMT annotations against files written by the FragPipe 25.0 Swing UI. Run the Java reference suite without installed analysis engines.
- Match the Java property escaping, modification precision, manifest endings and TMT separators. Reject conflicting quantification selections on import.
- Run the web interface independently with one local data folder configured in `.env`.
- Select LC-MS runs and FASTA files from disk, filter nested folders, reuse prepared databases and download individual job files.
- Keep synthetic jobs visibly separate from the optional FragPipe 25.0 Docker worker. Resume uses the original working directory and checks saved inputs.
- Install the typed Python package and run its checks from the project root using uv.
