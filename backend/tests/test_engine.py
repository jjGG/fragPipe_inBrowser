"""Automated unit & integration tests for the FragPipe-in-Browser Python engine."""

from __future__ import annotations

import asyncio
from pathlib import Path

import httpx

from app.core.manifest import (
    ManifestRow,
    parse_manifest_text,
    serialize_manifest_text,
    validate_inputs,
)
from app.core.workflows import (
    CATALOG,
    WORKFLOWS_DIR,
    parse_mods_table,
    parse_workflow_text,
    serialize_mods_table,
    serialize_workflow_text,
)
from app.main import app


def test_all_78_official_workflows_roundtrip_losslessly() -> None:
    """Every single bundled Nesvilab FragPipe v24.0 .workflow file must round-trip key-for-key."""
    wf_files = sorted(WORKFLOWS_DIR.glob("*.workflow"))
    assert len(wf_files) >= 75

    for wf_path in wf_files:
        raw = wf_path.read_text(encoding="utf-8", errors="replace")
        parsed1 = parse_workflow_text(raw)
        assert len(parsed1) > 200, f"{wf_path.name} had unexpectedly few keys"

        serialized = serialize_workflow_text(parsed1, workflow_name=wf_path.stem)
        parsed2 = parse_workflow_text(serialized)
        assert parsed1 == parsed2, f"Round-trip mismatch in {wf_path.name}"


def test_java_escaped_ptmprophet_cmdline_preserved() -> None:
    """Verify escaped '=' and ':' in ptmprophet.cmdline survive round-trip uncorrupted."""
    lfq = CATALOG.workflows["LFQ-MBR"]
    cmdline = lfq["ptmprophet.cmdline"]
    assert "FRAGPPMTOL=10" in cmdline
    assert "M:15.9949" in cmdline

    exported = serialize_workflow_text({"ptmprophet.cmdline": cmdline}, workflow_name="Test")
    assert r"FRAGPPMTOL\=10" in exported
    assert r"M\:15.9949" in exported
    reparsed = parse_workflow_text(exported)
    assert reparsed["ptmprophet.cmdline"] == cmdline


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


def test_manifest_serialization_and_validation() -> None:
    rows = [
        ManifestRow(path="/data/sample_01.mzML", experiment="Ctrl", bioreplicate=1, dataType="DDA"),
        ManifestRow(path="/data/sample_02.mzML", experiment="Ctrl", bioreplicate=2, dataType="DDA"),
    ]
    txt = serialize_manifest_text(rows)
    assert txt == "/data/sample_01.mzML\tCtrl\t1\tDDA\n/data/sample_02.mzML\tCtrl\t2\tDDA\n"
    parsed = parse_manifest_text(txt)
    assert len(parsed) == 2
    assert parsed[1].bioreplicate == 2

    # Test FragPipe filename warnings (spaces & multiple dots) and missing FASTA error
    bad_rows = [ManifestRow(path="/data/bad file.1.mzML", experiment="Ctrl", bioreplicate=1, dataType="DDA")]
    issues = validate_inputs({"database.db-path": ""}, bad_rows)
    severities = {i.severity for i in issues}
    assert "error" in severities
    assert any("spaces" in i.message for i in issues)
    assert any("multiple dots" in i.message for i in issues)


async def test_api_endpoints_and_simulated_job_with_bfabric_staging() -> None:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Health & Schema
        r_health = await client.get("/api/health")
        assert r_health.status_code == 200
        assert r_health.json()["workflows_loaded"] == 78

        r_schema = await client.get("/api/schema")
        assert r_schema.status_code == 200
        schema_data = r_schema.json()
        assert len(schema_data["tabs"]) == 17
        assert len(schema_data["enzymes"]) >= 20
        assert len(schema_data["parameters"]) >= 410

        # 2. Fetch LFQ-MBR preset & B-Fabric staged resources
        r_wf = await client.get("/api/workflows/LFQ-MBR")
        assert r_wf.status_code == 200
        wf_payload = r_wf.json()
        assert "MSFragger" in wf_payload["activeTools"]
        assert "IonQuant" in wf_payload["activeTools"]

        r_res = await client.get("/api/bfabric/resources?containerId=32410")
        assert r_res.status_code == 200
        bfabric_files = r_res.json()
        assert len(bfabric_files) == 6

        # 3. Preview execution plan
        params = wf_payload["params"]
        params["database.db-path"] = "/databases/fgcz_9606_HUMAN_swissprot_2026_withDecoys.fasta"
        manifest = [
            {
                "path": f["staged_path"],
                "experiment": f["suggested_experiment"],
                "bioreplicate": f["suggested_bioreplicate"],
                "dataType": f["suggested_data_type"],
            }
            for f in bfabric_files[:2]
        ]
        job_req = {
            "jobName": "Pytest_LFQ_Run",
            "workflowPreset": "LFQ-MBR",
            "params": params,
            "manifest": manifest,
            "threads": 8,
            "ramGb": 32,
            "dryRun": False,
            "executionMode": "simulate",
            "autoStageBfabric": True,
            "containerId": 32410,
        }

        r_prev = await client.post("/api/execution/preview", json=job_req)
        assert r_prev.status_code == 200
        prev = r_prev.json()
        assert "--headless" in prev["headless_cli"]
        assert "docker run" in prev["docker_cli"]
        assert len(prev["validation_issues"]) == 0
        assert any(step["tool"] == "MSFragger" for step in prev["pipeline_steps"])

        # 4. Submit simulated job and await completion + B-Fabric Workunit registration
        r_sub = await client.post("/api/jobs", json=job_req)
        assert r_sub.status_code == 200
        job_id = r_sub.json()["job_id"]

        final_job = None
        for _ in range(40):
            await asyncio.sleep(0.15)
            rj = await client.get(f"/api/jobs/{job_id}")
            assert rj.status_code == 200
            final_job = rj.json()
            if final_job["status"] in ("COMPLETED", "FAILED", "CANCELLED"):
                break

        assert final_job is not None
        assert final_job["status"] == "COMPLETED"
        assert final_job["bfabric_workunit"] is not None
        assert len(final_job["bfabric_workunit"]["resources"]) >= 5
        assert any(f["name"] == "combined_protein.tsv" for f in final_job["output_files"])


async def test_tmt16_and_diapasef_dags_and_spa_serving() -> None:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Verify unified compiled SPA is served at '/'
        r_root = await client.get("/")
        assert r_root.status_code == 200
        assert "FragPipe v24.0 Web" in r_root.text

        # 2. Verify TMT16-phospho preset + TMT channel annotation.txt generation
        r_tmt = await client.get("/api/workflows/TMT16-phospho")
        assert r_tmt.status_code == 200
        tmt_data = r_tmt.json()
        tmt_params = tmt_data["params"]
        tmt_params["database.db-path"] = "/databases/fgcz_9606_HUMAN_swissprot_2026_withDecoys.fasta"

        r_tmt_prev = await client.post(
            "/api/execution/preview",
            json={
                "jobName": "TMT16_Phospho_Test",
                "workflowPreset": "TMT16-phospho",
                "params": tmt_params,
                "manifest": [
                    {
                        "path": "/data/bfabric/p34805/Plex1/Frac01.raw",
                        "experiment": "Plex1",
                        "bioreplicate": 1,
                        "dataType": "DDA",
                    }
                ],
                "tmtAnnotations": [
                    {
                        "experiment": "Plex1",
                        "rows": [
                            {"channel": "126", "sample": "Ctrl_1"},
                            {"channel": "134N", "sample": "Bridge_Plex1"},
                        ],
                    }
                ],
                "threads": 16,
                "ramGb": 64,
                "dryRun": True,
                "executionMode": "simulate",
                "containerId": 34805,
            },
        )
        assert r_tmt_prev.status_code == 200
        tmt_plan = r_tmt_prev.json()
        assert "Plex1/annotation.txt" in tmt_plan["tmt_annotations"]
        assert "134N\tBridge_Plex1" in tmt_plan["tmt_annotations"]["Plex1/annotation.txt"]
        assert "TMT-Integrator" in tmt_plan["active_tools"]
        assert "--dry-run" in tmt_plan["headless_cli"]

        # 3. Verify DIA_SpecLib_Quant_diaPASEF pipeline DAG (diaTracer -> MSFragger -> EasyPQP -> DIA-NN)
        r_dia = await client.get("/api/workflows/DIA_SpecLib_Quant_diaPASEF")
        assert r_dia.status_code == 200
        dia_tools = r_dia.json()["activeTools"]
        assert "diaTracer" in dia_tools
        assert "MSFragger" in dia_tools
        assert "EasyPQP (SpecLib)" in dia_tools
        assert "DIA-NN" in dia_tools

        # 4. Verify custom .workflow export & parse round-trip via API
        r_exp = await client.post(
            "/api/workflows/export",
            json={
                "workflowName": "FGCZ_Custom_Export",
                "params": tmt_params,
                "varMods": tmt_data["varMods"],
                "fixMods": tmt_data["fixMods"],
            },
        )
        assert r_exp.status_code == 200
        assert "# Workflow: FGCZ_Custom_Export" in r_exp.text

        r_imp = await client.post(
            "/api/workflows/parse",
            json={"name": "FGCZ_Reimported", "content": r_exp.text},
        )
        assert r_imp.status_code == 200
        assert r_imp.json()["params"]["database.db-path"] == tmt_params["database.db-path"]


async def test_workflow_selection_applies_all_domain_specific_settings() -> None:
    """Verify selecting diverse FragPipe presets populates every domain-specific parameter, mod, and summary."""
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Open Search preset
        r_open = await client.get("/api/workflows/Open")
        assert r_open.status_code == 200
        open_wf = r_open.json()
        op = open_wf["params"]
        assert op["msfragger.precursor_mass_lower"] == "-150"
        assert op["msfragger.precursor_mass_upper"] == "500"
        assert op["msfragger.precursor_mass_units"] == "0"  # Da
        assert op["msfragger.localize_delta_mass"] == "true"
        assert op["crystalc.run-crystalc"] == "true"
        assert op["peptide-prophet.run-peptide-prophet"] == "true"
        assert op["percolator.run-percolator"] == "false"
        assert op["ptmshepherd.run-shepherd"] == "true"
        assert op["freequant.run-freequant"] == "true"
        assert "<p" not in open_wf["cleanDescription"]
        assert [g["tab_id"] for g in open_wf["configuredGroups"]] == ["msfragger", "validation", "ptms"]

        # 2. TMT16-phospho preset
        r_tmt_p = await client.get("/api/workflows/TMT16-phospho")
        assert r_tmt_p.status_code == 200
        tp_wf = r_tmt_p.json()
        tp = tp_wf["params"]
        assert tp["msfragger.misc.fragger.clear-mz-lo"] == "125.5"
        assert tp["msfragger.misc.fragger.clear-mz-hi"] == "134.5"
        assert tp["ptmprophet.run-ptmprophet"] == "true"
        assert "STY:79.966331" in tp["ptmprophet.cmdline"]
        assert tp["tmtintegrator.run-tmtintegrator"] == "true"
        assert tp["tmtintegrator.channel_num"] == "TMT-16"
        assert "79.9663" in tp["tmtintegrator.mod_tag"]
        # STY variable mod must be enabled and K + N-Term Peptide fixed mods must be +304.20715
        assert any(m["sites"] == "STY" and m["enabled"] is True for m in tp_wf["varMods"])
        assert any("K" in m["sites"] and m["massDelta"] > 304.0 and m["enabled"] is True for m in tp_wf["fixMods"])
        assert any("N-Term Peptide" in m["sites"] and m["massDelta"] > 304.0 and m["enabled"] is True for m in tp_wf["fixMods"])

        # 3. SILAC3 preset
        r_silac = await client.get("/api/workflows/SILAC3")
        assert r_silac.status_code == 200
        sp = r_silac.json()["params"]
        assert sp["ionquant.use-labeling"] == "true"
        assert sp["ionquant.use-lfq"] == "false"
        assert sp["ionquant.light"] == "K0;R0"
        assert "K4.025107" in sp["ionquant.medium"]
        assert "K8.014199" in sp["ionquant.heavy"]

        # 4. Nonspecific-HLA preset
        r_hla = await client.get("/api/workflows/Nonspecific-HLA")
        assert r_hla.status_code == 200
        hla_wf = r_hla.json()
        hp = hla_wf["params"]
        assert hp["msfragger.search_enzyme_name_1"] == "nonspecific"
        assert hp["msfragger.num_enzyme_termini"] == "0"
        assert hp["msfragger.digest_max_length"] == "25"
        assert all(m["enabled"] is False for m in hla_wf["fixMods"] if "C (cysteine)" in m["sites"])

        r_hla_c57 = await client.get("/api/workflows/Nonspecific-HLA-C57")
        assert any(m["enabled"] is True and m["massDelta"] > 57.0 for m in r_hla_c57.json()["fixMods"] if "C (cysteine)" in m["sites"])

        # 5. DIA_SpecLib_Quant_diaPASEF preset
        r_pasef = await client.get("/api/workflows/DIA_SpecLib_Quant_diaPASEF")
        assert r_pasef.status_code == 200
        pasef_wf = r_pasef.json()
        assert pasef_wf["recommendedDataType"] == "DIA"
        assert pasef_wf["recommendedImMs"] is True
        assert pasef_wf["params"]["diatracer.run-diatracer"] == "true"
        assert pasef_wf["params"]["diann.run-dia-nn"] == "true"
