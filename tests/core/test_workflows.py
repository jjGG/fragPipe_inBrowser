"""Preset and parameter round trips."""

from __future__ import annotations

from typing import TYPE_CHECKING

from fragpipe_web.core import workflows as wf
from fragpipe_web.core.workflows import (
    CATALOG,
    WORKFLOWS_DIR,
    parse_mods_table,
    parse_workflow_text,
    serialize_mods_table,
    serialize_workflow_text,
)

if TYPE_CHECKING:
    from pathlib import Path

    import pytest


def test_all_74_official_v25_workflows_roundtrip_losslessly() -> None:
    """Every single bundled Nesvilab FragPipe v25.0 .workflow file must round-trip key-for-key."""
    wf_files = sorted(WORKFLOWS_DIR.glob("*.workflow"))
    assert len(wf_files) == 74

    for wf_path in wf_files:
        raw = wf_path.read_text(encoding="utf-8", errors="replace")
        parsed1 = parse_workflow_text(raw)
        assert len(parsed1) > 250, f"{wf_path.name} had unexpectedly few keys"

        serialized = serialize_workflow_text(parsed1, workflow_name=wf_path.stem)
        parsed2 = parse_workflow_text(serialized)
        assert parsed1 == parsed2, f"Round-trip mismatch in {wf_path.name}"


def test_java_escaped_ptmprophet_rs_and_mass_offsets_preserved() -> None:
    """Verify escaped '=' and ':' in ptmprophet-rs.cmdline and msfragger.mass_offsets_detailed
    survive round-trip."""
    lfq = CATALOG.workflows["LFQ-MBR"]
    cmdline = lfq["ptmprophet-rs.cmdline"]
    assert "M:15.9949" in cmdline
    assert "--min-prob 0.5" in cmdline

    offsets = lfq["msfragger.mass_offsets_detailed"]
    assert "aa=" in offsets

    exported = serialize_workflow_text(
        {
            "ptmprophet-rs.cmdline": cmdline,
            "msfragger.mass_offsets_detailed": offsets,
        },
        workflow_name="Test",
    )
    assert r"M\:15.9949" in exported
    assert r"aa\=" in exported
    reparsed = parse_workflow_text(exported)
    assert reparsed["ptmprophet-rs.cmdline"] == cmdline
    assert reparsed["msfragger.mass_offsets_detailed"] == offsets


def test_modifications_table_codec() -> None:
    """Verify MSFragger var-mods and fix-mods table strings parse and serialize faithfully."""
    raw_var = CATALOG.workflows["LFQ-MBR"]["msfragger.table.var-mods"]
    mods = parse_mods_table(raw_var)
    assert len(mods) == 16
    assert mods[0].sites == "M"
    assert abs(mods[0].mass_delta - 15.9949) < 1e-4
    assert mods[0].enabled is True
    assert mods[0].max_occurrences == 3

    # Toggle phosphorylation (STY, 79.96633) on and re-serialize
    phospho = next(m for m in mods if m.sites == "STY")
    assert phospho.enabled is False
    phospho.enabled = True
    encoded = serialize_mods_table(mods)
    reparsed = parse_mods_table(encoded)
    assert next(m for m in reparsed if m.sites == "STY").enabled is True


def test_escape_sequences_and_continuations() -> None:
    special = serialize_workflow_text({"sample": "\u03b1#!😀"})
    assert r"sample=\u03B1\#\!\uD83D\uDE00" in special
    assert parse_workflow_text(special)["sample"] == "\u03b1#!😀"
    mods = parse_mods_table("0.123456789,C,true,1; 618.36018,C,true,1")
    assert serialize_mods_table(mods) == "0.123457,C,true,1; 618.36017,C,true,1"
    entries = {"one": " \tline\nbreak\rtest", "two": True, "empty": None}
    assert parse_workflow_text(serialize_workflow_text(entries)) == {
        "one": entries["one"],
        "two": "true",
        "empty": "",
    }
    text = "! ignored\ninvalid\nx\\:y:one\\\n  two\nemoji=\\u2603\nbad=\\uXXXX\nlast=line\\"
    assert parse_workflow_text(text) == {
        "x:y": "onetwo",
        "emoji": "☃",
        "bad": "uXXXX",
        "last": "line",
    }
    assert not wf.filter_props_for_workflow("do-not-cache.tmp")
    assert wf.clean_workflow_description("") == ""
    assert wf.infer_workflow_lcms_mode("DDA+", {}) == ("DDA+", False)
    assert serialize_mods_table(parse_mods_table("bad; ;x,S,true,1;2,S,true,1;")) == "2.0,S,true,1"


def test_custom_workflow_rules() -> None:
    for key, expected in (
        ("percolator.run-percolator", "tsv_pepXML_pin"),
        ("peptide-prophet.run-peptide-prophet", "tsv_pepXML"),
    ):
        params = wf.normalize_gui_invariants(
            {
                key: True,
                "msfragger.output_format": "tsv",
                "ionquant.use-lfq": True,
                "ionquant.use-labeling": True,
                "crystalc.x": "x",
                "custom": None,
                "diann.run-diann": True,
                "fragdia.run-fragdia": True,
            }
        )
        assert params["msfragger.output_format"] == expected
        assert params["custom"] == ""
        assert params["ionquant.use-lfq"] == params["diann.run-diann"] == "false"
        assert "crystalc.x" not in params
    params = {
        "diaumpire.run-diaumpire": "true",
        "fragmeta.run-fragmeta": "true",
        "msfragger.run-msfragger": "true",
        "msfragger.misc.slice-db": "invalid",
        "run-psm-validation": "false",
        "diann.run-diann": "true",
        "dia.run-dia-quant": "true",
        "saintexpress.run-saint-express": "true",
    }
    assert wf.detect_active_tools(params)[:3] == ["DIA-Umpire", "FragMeta", "MSFragger"]
    assert CATALOG.summarize_configured_groups(params)
    assert wf.map_key_to_tab("workdir") == "run"
    assert (
        CATALOG.format_param_display(next(iter(CATALOG.ui_translations)), "unexpected")
        == "unexpected"
    )


def test_partial_catalog(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(wf, "ENZYME_DEFS_PATH", tmp_path / "enzymes")
    monkeypatch.setattr(wf, "UI_TRANSLATIONS_PATH", tmp_path / "translations")
    monkeypatch.setattr(wf, "WORKFLOWS_DIR", tmp_path)
    assert wf.load_enzymes() == []
    assert wf.load_ui_translations() == {}
    (tmp_path / "enzymes").write_text("invalid definition")
    (tmp_path / "LFQ-MBR.workflow").write_text("test=true")
    partial = wf.WorkflowCatalog.load()
    assert partial.enzymes == []
    assert len(partial.summaries) == 1
    (tmp_path / "MultiplexedDIA-EmpLib.workflow").write_text("test=false")
    assert len(wf.WorkflowCatalog.load().summaries) == 2
