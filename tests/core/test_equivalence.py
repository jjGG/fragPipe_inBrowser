"""Compare API exports to captured Swing output and test result comparison separately."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import httpx
import pytest

from fragpipe_web.core.equivalence import (
    compare_fragpipe_outputs,
    compare_manifests,
    compare_workflows,
)
from fragpipe_web.core.workflows import (
    CATALOG,
    WORKFLOWS_DIR,
    detect_active_tools,
    normalize_gui_invariants,
    serialize_workflow_text,
)
from fragpipe_web.main import app


async def test_preset_exports_match_swing() -> None:
    """Reconstruct the real Swing exports from the checked-in source files and capture deltas."""
    fixtures = Path(__file__).parents[1] / "fixtures/fragpipe/25.0"
    captures = json.loads((fixtures / "exports.json").read_text())
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        wf_paths = sorted(WORKFLOWS_DIR.glob("*.workflow"))
        assert len(wf_paths) == 74

        for wf_path in wf_paths:
            name = wf_path.stem
            capture = captures[wf_path.name]
            lines = wf_path.read_text(encoding="utf-8").split("\n")
            for index, replacement in capture["replacements"]:
                lines[index] = replacement
            upstream_gui_text = "\n".join(lines)
            assert hashlib.sha256(upstream_gui_text.encode()).hexdigest() == capture["sha256"]

            # Simulate browser loading preset and exporting back to .workflow
            r_load = await client.get(f"/api/workflows/{name}")
            assert r_load.status_code == 200
            loaded = r_load.json()

            # Inject browser/machine-local runtime fields to verify
            # TabWorkflow.filterPropsForWorkflow strips them
            params_with_runtime = {
                **loaded["params"],
                "workflow.ram": "64",
                "workflow.threads": "24",
                "workdir": "/job/output",
                "fragpipe-config.tools-folder": "/opt/fragpipe_tools",
                "diann.executable-path": "/opt/diann/2.0/diann-linux",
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
            assert web_exported_text == upstream_gui_text, name

            # Verify excluded keys are stripped just like FragPipe v25.0 TabWorkflow.saveWorkflow
            assert "workflow.ram=" not in web_exported_text
            assert "workflow.threads=" not in web_exported_text
            assert "\nworkdir=" not in web_exported_text
            assert "fragpipe-config." not in web_exported_text
            assert "diann.executable-path=" not in web_exported_text

            report = compare_workflows(
                upstream_gui_text, web_exported_text, ignore_machine_keys=False
            )
            assert report.equivalent, (
                f"Preset '{name}' differed after web round-trip: "
                f"missing={report.missing_keys},"
                f" extra={report.extra_keys}, diffs={report.value_diffs}"
            )


def test_v25_reactive_couplings_and_tab_quant_single_step_invariants() -> None:
    """Verify coupled GUI widget rules from PSMValidation, TabQuant.keepMostSpecific, and
    DiaQuantification."""
    # 1. Switching Open (PeptideProphet) to Percolator must upgrade output_format to include _pin
    open_wf = dict(CATALOG.workflows["Open"])
    assert open_wf["peptide-prophet.run-peptide-prophet"] == "true"

    open_wf["percolator.run-percolator"] = "true"
    norm = normalize_gui_invariants(open_wf)
    assert norm["peptide-prophet.run-peptide-prophet"] == "false"
    assert "pin" in norm["msfragger.output_format"].lower()

    # 2. TabQuant.keepMostSpecific: if multiple quant flags are accidentally true, DIA > Isobaric
    # > MS1 wins
    conflict = dict(CATALOG.workflows["LFQ-MBR"])
    conflict["quantitation.run-label-free-quant"] = "true"
    conflict["tmtintegrator.run-tmtintegrator"] = "true"
    conflict["dia.run-dia-quant"] = "true"
    resolved = normalize_gui_invariants(conflict)
    assert resolved["dia.run-dia-quant"] == "true"
    assert resolved["tmtintegrator.run-tmtintegrator"] == "false"
    assert resolved["quantitation.run-label-free-quant"] == "false"
    assert "FragDIA" in detect_active_tools(resolved)
    assert "IonQuant" not in detect_active_tools(resolved)
    assert "TMT-Integrator" not in detect_active_tools(resolved)


def test_windows_gui_vs_linux_docker_manifest_comparison() -> None:
    win_manifest = (
        "D:\\Local_Data\\p32410\\20261210_Ctrl_01.mzML\tControl\t1\tDDA\n"
        "D:\\Local_Data\\p32410\\20261210_Ctrl_02.mzML\tControl\t2\tDDA\n"
        "D:\\Local_Data\\p32410\\20261210_Treat_01.mzML\tTreated\t1\tDDA\n"
    )
    docker_manifest = (
        "/data/p32410/20261210_Ctrl_01.mzML\tControl\t1\tDDA\n"
        "/data/p32410/20261210_Ctrl_02.mzML\tControl\t2\tDDA\n"
        "/data/p32410/20261210_Treat_01.mzML\tTreated\t1\tDDA\n"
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
    cross-OS runs (including FragDIA tables and tiny 1e-5 float rounding) and fail diverged runs.
    """
    gui_dir = tmp_path / "gui_out"
    docker_dir = tmp_path / "docker_out"
    (gui_dir / "dia-quant-output").mkdir(parents=True)
    (docker_dir / "dia-quant-output").mkdir(parents=True)

    # Write reference GUI workflows & outputs
    gui_wf = tmp_path / "gui.workflow"
    web_wf = tmp_path / "web.workflow"
    lfq_params = dict(CATALOG.workflows["LFQ-MBR"])
    gui_wf.write_text(
        serialize_workflow_text(
            {**lfq_params, "database.db-path": "D:\\db\\human.fasta"}, "LFQ-MBR"
        ),
        encoding="utf-8",
    )
    web_wf.write_text(
        serialize_workflow_text(
            {**lfq_params, "database.db-path": "/databases/human.fasta"}, "LFQ-MBR"
        ),
        encoding="utf-8",
    )

    (gui_dir / "combined_protein.tsv").write_text(
        "Protein\tGene\tCtrl Intensity\tTreat Intensity"
        "\tCtrl MaxLFQ Intensity\tTreat MaxLFQ Intensity\n"
        "sp|P02768|ALBU_HUMAN\tALB\t5000000.0\t5200000.0\t5010000.0\t5210000.0\n"
        "sp|P04406|G3P_HUMAN\tGAPDH\t2100000.0\t2050000.0\t2110000.0\t2045000.0\n"
        "sp|P60709|ACTB_HUMAN\tACTB\t8900000.0\t8850000.0\t8910000.0\t8860000.0\n",
        encoding="utf-8",
    )
    # Simulate 1e-5 cross-OS floating-point rounding on Linux Docker
    (docker_dir / "combined_protein.tsv").write_text(
        "Protein\tGene\tCtrl Intensity\tTreat Intensity"
        "\tCtrl MaxLFQ Intensity\tTreat MaxLFQ Intensity\n"
        "sp|P02768|ALBU_HUMAN\tALB\t5000005.0\t5199995.0\t5010002.0\t5210004.0\n"
        "sp|P04406|G3P_HUMAN\tGAPDH\t2100002.0\t2049998.0\t2110001.0\t2045002.0\n"
        "sp|P60709|ACTB_HUMAN\tACTB\t8900008.0\t8850004.0\t8910005.0\t8859997.0\n",
        encoding="utf-8",
    )

    (gui_dir / "dia-quant-output" / "fragdia_protein.tsv").write_text(
        "Protein.Group\tGenes\tRun1 MaxLFQ Intensity\tRun2 MaxLFQ Intensity\n"
        "P02768\tALB\t1400000.0\t1450000.0\n"
        "P04406\tGAPDH\t910000.0\t920000.0\n",
        encoding="utf-8",
    )
    (docker_dir / "dia-quant-output" / "fragdia_protein.tsv").write_text(
        "Protein.Group\tGenes\tRun1 MaxLFQ Intensity\tRun2 MaxLFQ Intensity\n"
        "P02768\tALB\t1400002.0\t1449999.0\n"
        "P04406\tGAPDH\t910001.0\t920002.0\n",
        encoding="utf-8",
    )

    rep = compare_fragpipe_outputs(gui_dir, docker_dir)
    assert rep.passed is True
    assert len(rep.tables_checked) == 2
    assert all(t.id_jaccard == 1.0 and t.min_pearson_r2 > 0.999999 for t in rep.tables_checked)

    # Run the standalone QA CLI script end-to-end
    script_path = Path(__file__).resolve().parents[2] / "scripts" / "verify_gui_vs_docker.py"
    proc_ok = subprocess.run(  # noqa: S603 - fixed executable and isolated test files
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

    # Now perturb protein identifications/quantification (as if wrong enzyme or MBR setting was
    # used) -> MUST FAIL
    (docker_dir / "combined_protein.tsv").write_text(
        "Protein\tGene\tCtrl Intensity\tTreat Intensity"
        "\tCtrl MaxLFQ Intensity\tTreat MaxLFQ Intensity\n"
        "sp|P02768|ALBU_HUMAN\tALB\t1200000.0\t9800000.0\t1200000.0\t9800000.0\n"
        "sp|Q99999|WRONG_HUMAN\tWRONG\t2100002.0\t2049998.0\t2110001.0\t2045002.0\n",
        encoding="utf-8",
    )
    rep_fail = compare_fragpipe_outputs(gui_dir, docker_dir)
    assert rep_fail.passed is False


@pytest.mark.skipif(
    os.environ.get("FRAGPIPE_RUN_DOCKER_E2E") != "1" or shutil.which("docker") is None,
    reason=(
        "Set FRAGPIPE_RUN_DOCKER_E2E=1 on a Linux host with fragpipe-headless:25.0 image to run "
        "live container dry-run."
    ),
)
def test_live_docker_headless_dry_run_accepts_generated_workflow(tmp_path: Path) -> None:
    """When run on the Docker host, executes real `fragpipe --headless --dry-run` on web-
    generated files."""
    image = os.environ.get("FRAGPIPE_DOCKER_IMAGE", "fragpipe-headless:25.0")
    fp_bin = os.environ.get("FRAGPIPE_CONTAINER_BIN", "/fragpipe_bin/current/bin/fragpipe")
    wf = tmp_path / "fragpipe.workflow"
    man = tmp_path / "fragpipe-files.fp-manifest"
    fasta = tmp_path / "test.fasta"
    mzml = tmp_path / "sample1.mzML"
    out = tmp_path / "out"
    out.mkdir()

    fasta.write_text(
        ">sp|P02768|ALBU_HUMAN\nMKWVTFISLLFLFSSAYSRGVFRR\n>rev_sp|P02768|ALBU_HUMAN\nRRFRVGRSYASSFLFLLSIFFTVWKM\n"
    )
    mzml.write_text("<mzML/>")
    params = dict(CATALOG.workflows["LFQ-MBR"])
    params["database.db-path"] = "/job/test.fasta"
    wf.write_text(serialize_workflow_text(params, "LFQ-MBR"))
    man.write_text("/job/sample1.mzML\texp1\t1\tDDA\n")

    docker_path = shutil.which("docker")
    assert docker_path is not None
    res = subprocess.run(  # noqa: S603 - fixed executable and isolated test files
        [
            docker_path,
            "run",
            "--rm",
            "--platform",
            "linux/amd64",
            "-v",
            f"{tmp_path}:/job",
            image,
            fp_bin,
            "--headless",
            "--dry-run",
            "--workflow",
            "/job/fragpipe.workflow",
            "--manifest",
            "/job/fragpipe-files.fp-manifest",
            "--workdir",
            "/job/out",
            "--threads",
            "4",
            "--ram",
            "8",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert res.returncode == 0, res.stdout + res.stderr


@pytest.mark.parametrize("candidate", ["", "1,A,true,1", "1,K,false,1", "1,K,true,2", "2,K,true,1"])
def test_detect_modified_workflow(candidate: str) -> None:
    key = "msfragger.table.var-mods"
    report = compare_workflows(
        f"workflow.ram=12\nx=1\na=yes\n{key}=1,K,true,1", f"x=1.0\na=no\n{key}={candidate}"
    )
    assert {diff.key for diff in report.value_diffs} == {"a", key}
    assert not compare_manifests("abc.raw\n", "").equivalent


def test_partial_results_and_missing_values(tmp_path: Path) -> None:
    other = tmp_path / "other"
    other.mkdir()
    text = "Protein\tIntensity\tIntensity2\nA\t10\t2\nB\t10\tNA\nC\tNA\tbad\n"
    (tmp_path / "combined_protein.tsv").write_text(text)
    assert not compare_fragpipe_outputs(tmp_path, other).passed
    saved = other / "combined_protein.tsv"
    saved.write_text(text)
    assert compare_fragpipe_outputs(tmp_path, other).passed
    saved.write_text(text.replace("A\t10", "A\t5"))
    assert not compare_fragpipe_outputs(tmp_path, other).passed
