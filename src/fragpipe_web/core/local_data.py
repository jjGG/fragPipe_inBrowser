"""Translate between the configured host folder, web process and worker."""

from __future__ import annotations

import os
from pathlib import Path, PurePosixPath
from typing import Literal

from dotenv import load_dotenv
from pydantic import BaseModel

load_dotenv(Path.cwd() / ".env")


def host_data_directory() -> Path:
    """Choose the host path used by both Docker mounts and local browsing."""
    folder = Path(os.environ.get("FRAGPIPE_DATA_DIR", Path.cwd() / "sample_data")).expanduser()
    if not folder.is_absolute():
        message = "FRAGPIPE_DATA_DIR must be an absolute path on the Docker host."
        raise ValueError(message)
    return folder


HOST_DATA = host_data_directory()
# Compose mounts the host folder read-only in the browser service.
DATA_ROOT = Path(os.environ.get("FRAGPIPE_DATA_ROOT", HOST_DATA)).resolve()
WORKER_DATA = PurePosixPath("/data")
WORK_BROWSER_ROOT = PurePosixPath("/work")
RUN_FORMATS = (".raw", ".mzml", ".mzxml", ".mgf")
GENERATED_RUNS = (
    "_calibrated.mzml",
    "_uncalibrated.mzml",
    "_calibrated.mgf",
    "_uncalibrated.mgf",
    "_diatracer.mzml",
)
FASTA_FORMATS = (".fasta", ".fas", ".fa")
COMPRESSED_FASTA = tuple(f"{ext}.gz" for ext in FASTA_FORMATS)
FileKind = Literal["runs", "fasta"]


class Entry(BaseModel):
    """A directory or selectable file in the data browser."""

    name: str
    path: str
    folder: bool
    size: int | None


def relative_data_path(path: str) -> Path:
    """Accept a path relative to the data root, a host path or a worker path."""
    posix = PurePosixPath(path)
    candidate = Path(path)
    if ".." in posix.parts or ".." in candidate.parts or any(c in path for c in "\t\n\r\0"):
        message = "Invalid path within the data folder."
        raise ValueError(message)
    if posix.is_relative_to(WORKER_DATA):
        return Path(*posix.relative_to(WORKER_DATA).parts)
    if not candidate.anchor:
        return candidate
    for root in (HOST_DATA, DATA_ROOT):
        if candidate.is_relative_to(root):
            return candidate.relative_to(root)
    message = f"Select a file under {HOST_DATA} or /data."
    raise ValueError(message)


def resolve_data(path: str) -> Path:
    """Resolve a path without crossing the configured directory boundary."""
    return _resolve_without_links(DATA_ROOT, relative_data_path(path))


def _resolve_without_links(root: Path, relative: Path) -> Path:
    item = root
    for part in relative.parts:
        item = item / part
        if item.is_symlink():
            message = "Symbolic links are not available in the file browser."
            raise ValueError(message)
    return item


def resolve_work_folder(folder: str, root: Path) -> Path:
    """Resolve a browser folder under the configured work directory."""
    path = PurePosixPath(folder)
    if not path.is_relative_to(WORK_BROWSER_ROOT) or ".." in path.parts or "\\" in folder:
        message = "Choose a folder inside the configured work folder."
        raise ValueError(message)
    relative = Path(*path.relative_to(WORK_BROWSER_ROOT).parts)
    if relative.anchor or "\0" in folder:
        message = "Invalid path within the work folder."
        raise ValueError(message)
    return _resolve_without_links(root, relative)


def list_work_folder(folder: str, root: Path) -> list[Entry]:
    """List visible subfolders and saved manifests under the work directory."""
    entries: list[Entry] = []
    for item in resolve_work_folder(folder, root).iterdir():
        if item.name.startswith(".") or item.is_symlink():
            continue
        is_folder = item.is_dir()
        if is_folder or (item.suffix.lower() == ".fp-manifest" and item.is_file()):
            entries.append(
                Entry(
                    name=item.name,
                    path=(WORK_BROWSER_ROOT / item.relative_to(root).as_posix()).as_posix(),
                    folder=is_folder,
                    size=None,
                )
            )
    return sorted(entries, key=lambda entry: (not entry.folder, entry.name.casefold()))


def create_work_folder(folder: str, name: str, root: Path) -> str:
    """Create a single subfolder of a browsable work directory."""
    name = name.strip()
    if not name or name.startswith(".") or any(c in name for c in "/\\\t\r\n\0"):
        message = "Enter a folder name without slashes or a leading dot."
        raise ValueError(message)
    path = PurePosixPath(folder) / name
    resolve_work_folder(path.as_posix(), root).mkdir()
    return path.as_posix()


def _selectable(item: Path, kind: FileKind) -> bool:
    if item.is_dir():
        return kind == "runs" and item.suffix.lower() == ".d"
    if kind == "runs" and item.name.lower().endswith(GENERATED_RUNS):
        return False
    extensions = RUN_FORMATS if kind == "runs" else FASTA_FORMATS + COMPRESSED_FASTA
    return item.is_file() and item.name.lower().endswith(extensions)


def list_folder(folder: str, kind: FileKind, recursive: bool = False) -> list[Entry]:
    """List local inputs, optionally including nested files. Keep Bruker bundles intact."""
    directory = resolve_data(folder)
    entries: list[Entry] = []
    pending = [directory]
    while pending:
        current = pending.pop()
        for item in current.iterdir():
            if item.name.startswith(".") or item.is_symlink():
                continue
            is_folder = item.is_dir() and item.suffix.lower() != ".d"
            if is_folder and recursive:
                pending.append(item)
                continue
            if is_folder or _selectable(item, kind):
                entries.append(
                    Entry(
                        name=item.relative_to(directory).as_posix(),
                        path=(WORKER_DATA / item.relative_to(DATA_ROOT).as_posix()).as_posix(),
                        folder=is_folder,
                        size=None if item.is_dir() else item.stat().st_size,
                    )
                )
    return sorted(entries, key=lambda entry: (not entry.folder, entry.name.casefold()))


def resolve_fasta(path: str, workspace: Path) -> Path:
    """Limit FASTA reads to the configured data folder and prepared databases."""
    candidate = Path(path)
    if candidate.is_relative_to(workspace):
        item = candidate.resolve()
        if not item.is_relative_to(workspace.resolve()):
            message = "FASTA file is outside the prepared database folder."
            raise ValueError(message)
    else:
        item = resolve_data(path)
    if not _selectable(item, "fasta"):
        message = f"FASTA file unavailable: {path}"
        raise ValueError(message)
    return item


def _checked_run(path: str) -> Path:
    item = resolve_data(path)
    if not _selectable(item, "runs"):
        message = f"LC-MS input unavailable or unsupported: {path}"
        raise ValueError(message)
    return item


def worker_run(path: str) -> str:
    """Validate a run on disk and return its canonical path in the worker."""
    item = _checked_run(path)
    return (WORKER_DATA / item.relative_to(DATA_ROOT).as_posix()).as_posix()


def host_run(path: str) -> str:
    """Validate a run on disk and return its native host path for local execution."""
    return str(_checked_run(path))


def _checked_fasta(path: str, workspace: Path) -> Path:
    item = resolve_fasta(path, workspace)
    if item.suffix.lower() == ".gz":
        message = "Prepare compressed FASTA files in the Database tab before running."
        raise ValueError(message)
    return item


def worker_fasta(path: str, workspace: Path) -> str:
    """Return a path readable by the worker, after checking the database exists."""
    item = _checked_fasta(path, workspace)
    if item.is_relative_to(workspace):
        return str(item)
    return (WORKER_DATA / item.relative_to(DATA_ROOT).as_posix()).as_posix()


def host_fasta(path: str, workspace: Path) -> str:
    """Return the native host path to a validated uncompressed FASTA database."""
    return str(_checked_fasta(path, workspace))


def display_data_path(item: Path) -> str:
    """Format a path inside DATA_ROOT using the configured HOST_DATA prefix."""
    return str(HOST_DATA / item.relative_to(DATA_ROOT))


def plex_directory(paths: list[str]) -> Path:
    """Return the single validated directory holding one TMT plex's LC-MS runs."""
    if not paths:
        message = "Assign LC-MS files to this experiment in the Workflow tab first."
        raise ValueError(message)
    folders = {_checked_run(path.strip()).parent for path in paths}
    if len(folders) > 1:
        message = "All LC-MS files in a TMT experiment must be in the same folder."
        raise ValueError(message)
    return next(iter(folders))


def find_plex_annotation(plex_dir: Path) -> Path | None:
    """Locate the single *annotation.txt file in a TMT plex directory, if present."""
    matches = sorted(
        item
        for item in plex_dir.iterdir()
        if not item.name.startswith(".")
        and not item.is_symlink()
        and item.is_file()
        and item.name.endswith("annotation.txt")
    )
    if len(matches) > 1:
        names = ", ".join(m.name for m in matches)
        message = (
            f"Multiple *annotation.txt files found in {display_data_path(plex_dir)}: {names}. "
            "Keep only one *annotation.txt file per plex folder."
        )
        raise ValueError(message)
    return matches[0] if matches else None


def write_plex_annotation(plex_dir: Path, filename_prefix: str, content: str) -> Path:
    """Write *annotation.txt in the plex directory, reusing any single existing file."""
    existing = find_plex_annotation(plex_dir)
    default_name = f"{filename_prefix}_annotation.txt" if filename_prefix else "annotation.txt"
    target = existing or (plex_dir / default_name)
    if target.is_symlink():
        message = "Symbolic links are not allowed for annotation files."
        raise ValueError(message)
    target.write_text(content, encoding="utf-8")
    return target
