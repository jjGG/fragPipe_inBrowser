"""Manifest and preflight checks."""

from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from fragpipe_web.core.manifest import (
    ManifestRow,
    TmtChannelRow,
    TmtExperimentAnnotation,
    build_pipeline_dag_preview,
    parse_manifest_text,
    parse_tmt_annotation_text,
    sanitize_tmt_sample,
    save_manifest,
    serialize_manifest_text,
    validate_inputs,
)
from fragpipe_web.core.workflows import CATALOG


def test_manifest_serialization_and_v25_preflight_validation() -> None:
    rows = [
        ManifestRow(path="/data/sample_01.mzML", experiment="Ctrl", bioreplicate=1, dataType="DDA"),
        ManifestRow(path="/data/sample_02.mzML", experiment="Ctrl", bioreplicate=2, dataType="DDA"),
    ]
    txt = serialize_manifest_text(rows)
    assert txt == "/data/sample_01.mzML\tCtrl\t1\tDDA\n/data/sample_02.mzML\tCtrl\t2\tDDA"
    parsed = parse_manifest_text(txt)
    assert len(parsed) == 2
    assert parsed[1].bioreplicate == 2

    # Test FragPipe filename warnings (spaces & multiple dots), *_diatracer.mzML rejection, and
    # missing FASTA error
    bad_rows = [
        ManifestRow(
            path="/data/bad file.1.mzML", experiment="Ctrl", bioreplicate=1, dataType="DDA"
        ),
        ManifestRow(
            path="/data/run01_diatracer.mzML", experiment="Ctrl", bioreplicate=2, dataType="DIA"
        ),
    ]
    issues = validate_inputs({"database.db-path": ""}, bad_rows)
    severities = {i.severity for i in issues}
    assert "error" in severities
    assert any("spaces" in i.message for i in issues)
    assert any("multiple dots" in i.message for i in issues)
    assert any("_diatracer.mzML" in i.message for i in issues)


def test_save_manifest_confines_names_and_skips_links(tmp_path: Path) -> None:
    outside = tmp_path / "outside.fp-manifest"
    work_dir = tmp_path / "work"
    work_dir.mkdir()
    (work_dir / "_outside.fp-manifest").symlink_to(outside)
    saved = save_manifest(work_dir, "../outside", [])
    assert saved == work_dir / "_outside (2).fp-manifest"
    assert not outside.exists()
    assert save_manifest(work_dir, "...", []) == work_dir / "manifest.fp-manifest"


def test_failed_manifest_write_removes_partial_file(tmp_path: Path) -> None:
    partial = tmp_path / "test.fp-manifest"
    partial.touch()
    output = MagicMock()
    output.write.side_effect = OSError("disk full")
    with (
        patch.object(Path, "open", return_value=output),
        pytest.raises(OSError, match="disk full"),
    ):
        save_manifest(tmp_path, "test", [])
    assert not partial.exists()


def test_preview_all_presets() -> None:
    rows = parse_manifest_text("DIA.d\nrun.raw\nthird.mzML")
    for params in CATALOG.workflows.values():
        steps = build_pipeline_dag_preview(params, rows, 4, 8, "/job/output")
        assert steps[-1].tool.startswith("FragViz")
        assert [s.step_number for s in steps] == list(range(1, len(steps) + 1))
        assert all(s.command_preview for s in steps)
        assert any(issue.target == "database.db-path" for issue in validate_inputs(params, rows))


def test_custom_preview_options() -> None:
    enabled: list[str] = [
        "diaumpire.run-diaumpire",
        "fragmeta.run-fragmeta",
        "msfragger.run-msfragger",
        "opair.run-opair",
        "mbg.run-mbg",
        "skyline.run-skyline",
        "fpopreporter.run-fpopreporter",
        "saintexpress.run-saint-express",
        "glycoreporter.run-glycoreporter",
        "tab-run.export_matched_fragments",
    ]
    params = dict.fromkeys(enabled, "true")
    params["run-psm-validation"] = "false"
    for value in ("2", "invalid"):
        params["msfragger.misc.slice-db"] = value
        steps = build_pipeline_dag_preview(params, [], 0, 0, "/job/output")
        assert any("FragDbSplitter" in s.tool for s in steps) == (value == "2")
        assert any(s.tool.startswith("Skyline") for s in steps)


def test_configuration_warnings() -> None:
    params = {
        "msbooster.run-msbooster": "true",
        "msbooster.model": "Koina",
        "database.db-path": "unsafe name.fa",
        "tmtintegrator.run-tmtintegrator": "true",
        "tmtintegrator.channel_num": "unknown",
        "dia.run-dia-quant": "true",
        "msfragger.output_format": "tsv",
    }
    for key in ("peptide-prophet.run-peptide-prophet", "percolator.run-percolator"):
        issues = validate_inputs(
            {**params, key: "true"}, parse_manifest_text("/bad folder/sämple.raw")
        )
        assert {issue.target for issue in issues} >= {
            "quant",
            "database.db-path",
            "msbooster.koina-url",
            "msfragger.output_format",
            "sämple.raw",
            "/bad folder",
        }


def test_tmt_annotation_parsing_and_validation() -> None:
    assert sanitize_tmt_sample("  ***  ", "126") == "Sample_126"
    parsed = parse_tmt_annotation_text("\ufeff# comment\n\n126 WT 1\n127N NA\n")
    assert parsed == [
        TmtChannelRow(channel="126", sample="WT_1"),
        TmtChannelRow(channel="127N", sample="NA"),
    ]
    with pytest.raises(ValueError, match="Invalid line"):
        parse_tmt_annotation_text("126\n")

    base_params = {
        "database.db-path": "/data/ref.fa",
        "quantitation.run-label-free-quant": "false",
        "tmtintegrator.run-tmtintegrator": "true",
        "tmtintegrator.channel_num": "TMT-10",
        "msfragger.table.fix-mods": "229.16293,K,true,1",
        "tmtintegrator.add_Ref": "-1",
        "tmtintegrator.ref_tag": "",
    }
    split_rows = [
        ManifestRow(path="/data/a/1.raw", experiment="Plex1", dataType="DIA"),
        ManifestRow(path="/data/b/2.raw", experiment="Plex1", dataType="DDA"),
    ]
    dup_annots = [
        TmtExperimentAnnotation(
            experiment="Plex1",
            rows=[
                TmtChannelRow(channel="126", sample="WT_1"),
                TmtChannelRow(channel="127N", sample="NA"),
                TmtChannelRow(channel="127C", sample="NA"),
            ],
        ),
        TmtExperimentAnnotation(
            experiment="Plex2",
            rows=[
                TmtChannelRow(channel="126", sample="WT_1"),
                TmtChannelRow(channel="127N", sample="WT_1"),
            ],
        ),
    ]
    issues = validate_inputs(base_params, split_rows, dup_annots)
    messages = " | ".join(i.message for i in issues)
    assert "DDA input files only" in messages
    assert "must be in one folder" in messages
    assert "Duplicate TMT sample names" in messages
    assert "Ref sample tag cannot be empty" in messages

    # Shared folder across two plexes + missing/matched reference channel + TMT-35 skip
    shared_rows = [
        ManifestRow(path="/data/shared/1.raw", experiment="Plex1", dataType="DDA"),
        ManifestRow(path="/data/shared/2.raw", experiment="Plex2", dataType="DDA"),
    ]
    ref_params = {**base_params, "tmtintegrator.ref_tag": "Bridge"}
    ref_annots = [
        TmtExperimentAnnotation(experiment="EmptyPlex", rows=[]),
        TmtExperimentAnnotation(
            experiment="Plex1", rows=[TmtChannelRow(channel="126", sample="WT_1")]
        ),
        TmtExperimentAnnotation(
            experiment="Plex2", rows=[TmtChannelRow(channel="126", sample="Bridge_2")]
        ),
    ]
    ref_issues = validate_inputs(ref_params, shared_rows, ref_annots)
    ref_msgs = " | ".join(i.message for i in ref_issues)
    assert "share folder" in ref_msgs
    assert "Experiment 'Plex1' needs exactly one reference channel" in ref_msgs
    assert "Experiment 'Plex2'" not in ref_msgs

    tmt35_issues = validate_inputs(
        {**ref_params, "tmtintegrator.channel_num": "TMT-35"},
        [ManifestRow(path="/data/p1/1.raw", experiment="Plex1", dataType="DDA")],
        [
            TmtExperimentAnnotation(
                experiment="Plex1", rows=[TmtChannelRow(channel="126", sample="WT_1")]
            )
        ],
    )
    assert not any(i.target == "tmtintegrator.ref_tag" for i in tmt35_issues)
