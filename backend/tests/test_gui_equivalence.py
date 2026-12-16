"""Automated GUI-vs-Browser/Docker Equivalence Verification Suite.

Ensures that configuring and exporting a workflow in `fragpipe-web` produces
the exact same `.workflow`, `.fp-manifest`, reactive Swing couplings, and
downstream scientific TSV tables as the desktop FragPipe GUI.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

import httpx
import pytest

from app.core.equivalence import (
    compare_fragpipe_outputs,
    compare_manifests,
    compare_workflows,
)
from app.core.workflows import (
    CATALOG,
    WORKFLOWS_DIR,
    detect_active_tools,
    normalize_gui_invariants,
    serialize_workflow_text,
)
from app.main import app


async def test_all_78_presets_export_100_percent_equivalent_to_upstream_gui() -> None:
    """Every single one of the 78 official FragPipe GUI .workflow files must pass
    full browser load -> Mod table decode/encode -> normalize -> export with ZERO diffs.
    """
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        wf_paths = sorted(WORKFLOWS_DIR.glob("*.workflow"))
        assert len(wf_paths) == 78

        for wf_path in wf_paths:
            name = wf_path.stem
            upstream_gui_text = wf_path.read_text(encoding="utf-8", errors="replace")

            # Simulate browser loading preset and exporting back to .workflow
            r_load = await client.get(f"/api/workflows/{name}")
            assert r_load.status_code == 200
            loaded = r_load.json()

            # Inject browser-side runtime fields to verify TabWorkflow.filterPropsForWorkflow strips them
            params_with_runtime = {
                **loaded["params"],
                "workflow.ram": "64",
                "workflow.threads": "24",
                "workdir": "/job/output",
                "fragpipe-config.tools-folder": "/opt/fragpipe_tools",
            }

            r_export = await client.post(
                "/api/workflows/export",
                json={
                    "workflowName": name,
                    "params": params_with_runtime,
                    "varMods": loaded["varMods"],
                    "fixMods": loaded["fixMods"],
                },
            )
            assert r_export.status_code == 200
            web_exported_text = r_export.text

            # Verify excluded keys are stripped just like TabWorkflow.saveWorkflow
            assert "workflow.ram=" not in web_exported_text
            assert "workflow.threads=" not in web_exported_text
            assert "\nworkdir=" not in web_exported_text
            assert "fragpipe-config." not in web_exported_text

            report = compare_workflows(upstream_gui_text, web_exported_text)
            assert report.equivalent, (
                f"Preset '{name}' differed after web round-trip: "
                f"missing={report.missing_keys}, extra={report.extra_keys}, diffs={report.value_diffs}"
            )


def test_swing_reactive_couplings_and_ms1_quant_semantics() -> None:
    """Verify coupled Swing widget rules from PercolatorPanel.java and QuantPanelLabelfree.java."""
    # 1. Switching glyco-N-HCD (tsv_pepXML + PeptideProphet) to Percolator must upgrade output_format to tsv_pepXML_pin
    glyco = dict(CATALOG.workflows["glyco-N-HCD"])
    assert glyco["msfragger.output_format"] == "tsv_pepXML"
    assert glyco["peptide-prophet.run-peptide-prophet"] == "true"

    glyco["percolator.run-percolator"] = "true"
    norm = normalize_gui_invariants(glyco)
    assert norm["peptide-prophet.run-peptide-prophet"] == "false"
    assert norm["msfragger.output_format"] == "tsv_pepXML_pin"

    # 2. QuantPanelLabelfree.java: Open.workflow has freequant.run-freequant=true,
    #    but master quantitation.run-label-free-quant=false -> neither IonQuant nor FreeQuant runs until master is true!
    open_wf = dict(CATALOG.workflows["Open"])
    assert open_wf["quantitation.run-label-free-quant"] == "false"
    assert open_wf["freequant.run-freequant"] == "true"
    assert "FreeQuant" not in detect_active_tools(open_wf)
    assert "IonQuant" not in detect_active_tools(open_wf)

    open_wf["quantitation.run-label-free-quant"] = "true"
    assert "FreeQuant" in detect_active_tools(open_wf)


def test_windows_gui_vs_linux_docker_manifest_comparison() -> None:
    win_manifest = (
        "D:\\FGCZ_Data\\p32410\\20261210_Ctrl_01.mzML\tControl\t1\tDDA\n"
        "D:\\FGCZ_Data\\p32410\\20261210_Ctrl_02.mzML\tControl\t2\tDDA\n"
        "D:\\FGCZ_Data\\p32410\\20261210_Treat_01.mzML\tTreated\t1\tDDA\n"
    )
    docker_manifest = (
        "/data/bfabric/p32410/20261210_Ctrl_01.mzML\tControl\t1\tDDA\n"
        "/data/bfabric/p32410/20261210_Ctrl_02.mzML\tControl\t2\tDDA\n"
        "/data/bfabric/p32410/20261210_Treat_01.mzML\tTreated\t1\tDDA\n"
    )
    rep_ok = compare_manifests(win_manifest, docker_manifest, compare_basenames=True)
    assert rep_ok.equivalent is True

    # Perturb replicate or dataType -> must fail
    bad_manifest = docker_manifest.replace("\tDDA", "\tDIA", 1)
    rep_bad = compare_manifests(win_manifest, bad_manifest, compare_basenames=True)
    assert rep_bad.equivalent is False
    assert len(rep_bad.mismatches) >= 1


def test_proteomics_tsv_result_equivalence_and_cli_script(tmp_path: Path) -> None:
    """Verify compare_fragpipe_outputs and scripts/verify_gui_vs_docker.py pass equivalent
    cross-OS runs (with tiny 1e-5 float rounding) and fail diverged runs.
    """
    gui_dir = tmp_path / "gui_out"
    docker_dir = tmp_path / "docker_out"
    gui_dir.mkdir()
    docker_dir.mkdir()

    # Write reference GUI workflows & outputs
    gui_wf = tmp_path / "gui.workflow"
    web_wf = tmp_path / "web.workflow"
    lfq_params = dict(CATALOG.workflows["LFQ-MBR"])
    gui_wf.write_text(
        serialize_workflow_text({**lfq_params, "database.db-path": "D:\\db\\human.fasta"}, "LFQ-MBR"),
        encoding="utf-8",
    )
    web_wf.write_text(
        serialize_workflow_text({**lfq_params, "database.db-path": "/databases/human.fasta"}, "LFQ-MBR"),
        encoding="utf-8",
    )

    (gui_dir / "combined_protein.tsv").write_text(
        "Protein\tGene\tCtrl Intensity\tTreat Intensity\tCtrl MaxLFQ Intensity\tTreat MaxLFQ Intensity\n"
        "sp|P02768|ALBU_HUMAN\tALB\t5000000.0\t5200000.0\t5010000.0\t5210000.0\n"
        "sp|P04406|G3P_HUMAN\tGAPDH\t2100000.0\t2050000.0\t2110000.0\t2045000.0\n"
        "sp|P60709|ACTB_HUMAN\tACTB\t8900000.0\t8850000.0\t8910000.0\t8860000.0\n",
        encoding="utf-8",
    )
    # Simulate 1e-5 cross-OS floating-point rounding on Linux Docker
    (docker_dir / "combined_protein.tsv").write_text(
        "Protein\tGene\tCtrl Intensity\tTreat Intensity\tCtrl MaxLFQ Intensity\tTreat MaxLFQ Intensity\n"
        "sp|P02768|ALBU_HUMAN\tALB\t5000005.0\t5199995.0\t5010002.0\t5210004.0\n"
        "sp|P04406|G3P_HUMAN\tGAPDH\t2100002.0\t2049998.0\t2110001.0\t2045002.0\n"
        "sp|P60709|ACTB_HUMAN\tACTB\t8900008.0\t8850004.0\t8910005.0\t8859997.0\n",
        encoding="utf-8",
    )

    (gui_dir / "psm.tsv").write_text(
        "Spectrum\tPeptide\tCharge\tProbability\tHyperscore\n"
        "run1.100.100.2\tLVNEVTEFAK\t2\t0.9998\t48.21\n"
        "run1.205.205.2\tGALQNIIPASTGAAK\t2\t0.9991\t52.10\n",
        encoding="utf-8",
    )
    (docker_dir / "psm.tsv").write_text(
        "Spectrum\tPeptide\tCharge\tProbability\tHyperscore\n"
        "run1.100.100.2\tLVNEVTEFAK\t2\t0.9998\t48.21\n"
        "run1.205.205.2\tGALQNIIPASTGAAK\t2\t0.9991\t52.10\n",
        encoding="utf-8",
    )

    rep = compare_fragpipe_outputs(gui_dir, docker_dir)
    assert rep.passed is True
    assert len(rep.tables_checked) == 2
    assert all(t.id_jaccard == 1.0 and t.min_pearson_r2 > 0.999999 for t in rep.tables_checked)

    # Run the standalone FGCZ QA CLI script end-to-end
    script_path = Path(__file__).resolve().parent.parent / "scripts" / "verify_gui_vs_docker.py"
    proc_ok = subprocess.run(
        [
            sys.executable,
            str(script_path),
            "--gui-workflow",
            str(gui_wf),
            "--web-workflow",
            str(web_wf),
            "--gui-results",
            str(gui_dir),
            "--docker-results",
            str(docker_dir),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc_ok.returncode == 0, proc_ok.stdout + proc_ok.stderr
    assert "[PASS] Workflow Comparison" in proc_ok.stdout
    assert "[PASS] Proteomics Output Table Equivalence" in proc_ok.stdout

    # Now perturb protein identifications/quantification (as if wrong enzyme or MBR setting was used) -> MUST FAIL
    (docker_dir / "combined_protein.tsv").write_text(
        "Protein\tGene\tCtrl Intensity\tTreat Intensity\tCtrl MaxLFQ Intensity\tTreat MaxLFQ Intensity\n"
        "sp|P02768|ALBU_HUMAN\tALB\t1200000.0\t9800000.0\t1200000.0\t9800000.0\n"
        "sp|Q99999|WRONG_HUMAN\tWRONG\t2100002.0\t2049998.0\t2110001.0\t2045002.0\n",
        encoding="utf-8",
    )
    rep_fail = compare_fragpipe_outputs(gui_dir, docker_dir)
    assert rep_fail.passed is False


@pytest.mark.skipif(
    os.environ.get("FRAGPIPE_RUN_DOCKER_E2E") != "1" or shutil.which("docker") is None,
    reason="Set FRAGPIPE_RUN_DOCKER_E2E=1 on FGCZ Linux host with fgcz/fragpipe-headless image to run live container dry-run.",
)
def test_live_docker_headless_dry_run_accepts_generated_workflow(tmp_path: Path) -> None:
    """When run on the FGCZ Docker host, executes real `fragpipe --headless --dry-run` on web-generated files."""
    image = os.environ.get("FRAGPIPE_DOCKER_IMAGE", "fgcz/fragpipe-headless:24.0")
    fp_bin = os.environ.get("FRAGPIPE_CONTAINER_BIN", "/fragpipe_bin/current/bin/fragpipe")
    wf = tmp_path / "fragpipe.workflow"
    man = tmp_path / "fragpipe-files.fp-manifest"
    fasta = tmp_path / "test.fasta"
    mzml = tmp_path / "sample1.mzML"
    out = tmp_path / "out"
    out.mkdir()

    fasta.write_text(">sp|P02768|ALBU_HUMAN\nMKWVTFISLLFLFSSAYSRGVFRR\n>rev_sp|P02768|ALBU_HUMAN\nRRFRVGRSYASSFLFLLSIFFTVWKM\n")
    mzml.write_text("<mzML/>")
    params = dict(CATALOG.workflows["LFQ-MBR"])
    params["database.db-path"] = "/job/test.fasta"
    wf.write_text(serialize_workflow_text(params, "LFQ-MBR"))
    man.write_text("/job/sample1.mzML\texp1\t1\tDDA\n")

    res = subprocess.run(
        [
            "docker", "run", "--rm", "-v", f"{tmp_path}:/job",
            image, fp_bin, "--headless", "--dry-run",
            "--workflow", "/job/fragpipe.workflow",
            "--manifest", "/job/fragpipe-files.fp-manifest",
            "--workdir", "/job/out", "--threads", "4", "--ram", "8",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert res.returncode == 0, res.stdout + res.stderr
