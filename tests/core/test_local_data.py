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


def test_tmt_plex_directory_and_annotation_files(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(data, "DATA_ROOT", tmp_path)
    monkeypatch.setattr(data, "HOST_DATA", Path("/host/data"))
    plex1 = tmp_path / "Plex1"
    plex2 = tmp_path / "Plex2"
    plex1.mkdir()
    plex2.mkdir()
    (plex1 / "f1.raw").touch()
    (plex2 / "f2.raw").touch()

    with pytest.raises(ValueError, match="Assign LC-MS"):
        data.plex_directory([])
    with pytest.raises(ValueError, match="same folder"):
        data.plex_directory(["/data/Plex1/f1.raw", "/data/Plex2/f2.raw"])

    folder = data.plex_directory(["/data/Plex1/f1.raw"])
    assert folder == plex1
    assert data.display_data_path(folder) == "/host/data/Plex1"
    assert data.find_plex_annotation(plex1) is None

    # First write creates <experiment>_annotation.txt; second write updates it in place
    saved = data.write_plex_annotation(plex1, "Plex1", "126 WT_1\n")
    assert saved == plex1 / "Plex1_annotation.txt"
    assert data.find_plex_annotation(plex1) == saved
    updated = data.write_plex_annotation(plex1, "Different", "126 WT_2\n")
    assert updated == saved
    assert saved.read_text(encoding="utf-8") == "126 WT_2\n"

    # Empty prefix writes annotation.txt; symlink target and multiple *annotation.txt fail
    plain = data.write_plex_annotation(plex2, "", "126 KO_1\n")
    assert plain == plex2 / "annotation.txt"
    (plex1 / "extra_annotation.txt").write_text("126 X\n", encoding="utf-8")
    with pytest.raises(ValueError, match="Multiple"):
        data.find_plex_annotation(plex1)

    plex3 = tmp_path / "Plex3"
    plex3.mkdir()
    (plex3 / "Plex3_annotation.txt").symlink_to(plain)
    with pytest.raises(ValueError, match="Symbolic links"):
        data.write_plex_annotation(plex3, "Plex3", "126 X\n")
