"""Local browsing and path boundaries."""

from pathlib import Path

import pytest

from fragpipe_web.core import local_data as data


def test_browse_host_paths_and_bruker_bundles(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(data, "DATA_ROOT", tmp_path)
    monkeypatch.setattr(data, "HOST_DATA", Path("/host/project"))
    for name in ("set", "bruker.d"):
        (tmp_path / name).mkdir()
    for name in ("set/a.mzML", "b.MGF", "c.raw", "d.mzXML", ".hidden.raw", "wrong.txt", "a.fa.gz"):
        (tmp_path / name).touch()
    for name in ("bruker.d/ignore.raw", "set/one_calibrated.mzML", "set/a_diatracer.mzML"):
        (tmp_path / name).touch()
    (tmp_path / "linked").symlink_to(tmp_path / "set")
    assert [item.name for item in data.list_folder("/data", "runs")] == [
        "set",
        "b.MGF",
        "bruker.d",
        "c.raw",
        "d.mzXML",
    ]
    assert [item.name for item in data.list_folder("/data", "fasta")] == ["set", "a.fa.gz"]
    assert [item.name for item in data.list_folder("/data", "runs", recursive=True)] == [
        "b.MGF",
        "bruker.d",
        "c.raw",
        "d.mzXML",
        "set/a.mzML",
    ]
    assert data.worker_run("/host/project/set/a.mzML") == "/data/set/a.mzML"
    assert data.worker_run("/data/set/a.mzML") == "/data/set/a.mzML"
    assert data.worker_run("bruker.d") == "/data/bruker.d"
    assert data.host_run("/data/set/a.mzML") == str(tmp_path / "set" / "a.mzML")
    for invalid in (
        "../extra.raw",
        "outside\tfoo.raw",
        "/host/project2/c.raw",
        "linked/a.mzML",
        "set",
        "wrong.txt",
        "missing.raw",
    ):
        with pytest.raises(ValueError, match=r"path|under|links|unavailable"):
            data.worker_run(invalid)


def test_fasta_paths(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    root = tmp_path / "files"
    root.mkdir()
    monkeypatch.setattr(data, "DATA_ROOT", root)
    db = tmp_path / "prepared"
    db.mkdir()
    (db / "good.fas").touch()
    (root / "plain.fasta").touch()
    (root / "test.fa.gz").touch()
    (db / "linked.fasta").symlink_to(root / "test.fa.gz")
    assert data.worker_fasta(str(db / "good.fas"), db) == str(db / "good.fas")
    assert data.worker_fasta("/data/plain.fasta", db) == "/data/plain.fasta"
    assert data.host_fasta("/data/plain.fasta", db) == str(root / "plain.fasta")
    for invalid in ("test.fa.gz", "unknown.fasta", str(db / "linked.fasta")):
        with pytest.raises(ValueError, match=r"compressed|unavailable|outside"):
            data.worker_fasta(invalid, db)


def test_relative_root_is_invalid(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("FRAGPIPE_DATA_DIR", "relative")
    with pytest.raises(ValueError, match="absolute"):
        data.host_data_directory()
