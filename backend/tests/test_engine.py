"""Automated unit & integration tests for the FragPipe-in-Browser v25.0 Python engine."""

from __future__ import annotations

import asyncio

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
    """Verify escaped '=' and ':' in ptmprophet-rs.cmdline and msfragger.mass_offsets_detailed survive round-trip."""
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


def test_manifest_serialization_and_v25_preflight_validation() -> None:
    rows = [
        ManifestRow(path="/data/sample_01.mzML", experiment="Ctrl", bioreplicate=1, dataType="DDA"),
        ManifestRow(path="/data/sample_02.mzML", experiment="Ctrl", bioreplicate=2, dataType="DDA"),
    ]
    txt = serialize_manifest_text(rows)
    assert txt == "/data/sample_01.mzML\tCtrl\t1\tDDA\n/data/sample_02.mzML\tCtrl\t2\tDDA\n"
    parsed = parse_manifest_text(txt)
    assert len(parsed) == 2
    assert parsed[1].bioreplicate == 2

    # Test FragPipe filename warnings (spaces & multiple dots), *_diatracer.mzML rejection, and missing FASTA error
    bad_rows = [
        ManifestRow(path="/data/bad file.1.mzML", experiment="Ctrl", bioreplicate=1, dataType="DDA"),
        ManifestRow(path="/data/run01_diatracer.mzML", experiment="Ctrl", bioreplicate=2, dataType="DIA"),
    ]
    issues = validate_inputs({"database.db-path": ""}, bad_rows)
    severities = {i.severity for i in issues}
    assert "error" in severities
    assert any("spaces" in i.message for i in issues)
    assert any("multiple dots" in i.message for i in issues)
    assert any("_diatracer.mzML" in i.message for i in issues)


async def test_api_endpoints_and_simulated_v25_job_with_bfabric_staging() -> None:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Health & Schema (14 tabs, 74 v25.0 workflows, 24 enzymes incl. HTA, 500 keys)
        r_health = await client.get("/api/health")
        assert r_health.status_code == 200
        health = r_health.json()
        assert health["fragpipe_version"] == "25.0"
        assert health["workflows_loaded"] == 74

        r_schema = await client.get("/api/schema")
        assert r_schema.status_code == 200
        schema_data = r_schema.json()
        assert len(schema_data["tabs"]) == 14
        assert any(e["name"] == "HTA" for e in schema_data["enzymes"])
        assert len(schema_data["parameters"]) >= 495

        # 2. Runtime config includes 6 bundled v25.0 engine tiles
        r_rt = await client.get("/api/config/runtime")
        assert r_rt.status_code == 200
        rt_data = r_rt.json()
        assert rt_data["fragpipe_target_version"] == "25.0"
        assert len(rt_data["engine_tiles"]) == 6
        assert {t["name"] for t in rt_data["engine_tiles"]} == {
            "MSFragger",
            "diaTracer",
            "FragCast",
            "IonQuant",
            "FragDIA",
            "FragNovo",
        }

        # 3. Fetch LFQ-MBR preset & B-Fabric staged resources
        r_wf = await client.get("/api/workflows/LFQ-MBR")
        assert r_wf.status_code == 200
        wf_payload = r_wf.json()
        assert "MSFragger" in wf_payload["activeTools"]
        assert "MSBooster (FragCast)" in wf_payload["activeTools"]
        assert "IonQuant" in wf_payload["activeTools"]

        r_res = await client.get("/api/bfabric/resources?containerId=32410")
        assert r_res.status_code == 200
        bfabric_files = r_res.json()
        assert len(bfabric_files) == 6

        # 4. Preview execution plan (with --resume check)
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
            "jobName": "Pytest_LFQ_v25_Run",
            "workflowPreset": "LFQ-MBR",
            "params": params,
            "manifest": manifest,
            "threads": 8,
            "ramGb": 32,
            "dryRun": False,
            "resume": True,
            "executionMode": "simulate",
            "autoStageBfabric": True,
            "containerId": 32410,
        }

        r_prev = await client.post("/api/execution/preview", json=job_req)
        assert r_prev.status_code == 200
        prev = r_prev.json()
        assert "--headless" in prev["headless_cli"]
        assert "--resume" in prev["headless_cli"]
        assert "--config-tools-folder" not in prev["headless_cli"]
        assert "fgcz/fragpipe-headless:25.0" in prev["docker_cli"]
        assert len(prev["validation_issues"]) == 0
        assert any(step["tool"].startswith("MSFragger") for step in prev["pipeline_steps"])
        assert any(step["tool"].startswith("FragViz") for step in prev["pipeline_steps"])

        # 5. Submit simulated job and await completion + B-Fabric Workunit registration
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


async def test_tmt_dia_denovo_dags_legacy_v24_migration_and_spa_serving() -> None:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Verify unified compiled SPA is served at '/' with v25.0 title
        r_root = await client.get("/")
        assert r_root.status_code == 200
        assert "FragPipe v25.0 Web" in r_root.text

        # 2. Verify TMT16-phospho preset + TMT channel annotation.txt generation + PTMProphet-rs
        r_tmt = await client.get("/api/workflows/TMT16-phospho")
        assert r_tmt.status_code == 200
        tmt_data = r_tmt.json()
        tmt_params = tmt_data["params"]
        tmt_params["database.db-path"] = "/databases/fgcz_9606_HUMAN_swissprot_2026_withDecoys.fasta"

        r_tmt_prev = await client.post(
            "/api/execution/preview",
            json={
                "jobName": "TMT16_Phospho_v25_Test",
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
        assert "PTMProphet-rs" in tmt_plan["active_tools"]
        assert "--dry-run" in tmt_plan["headless_cli"]

        # 3. Verify DIA-EmpLib pipeline DAG with Bruker .d input auto-triggers diaTracer -> MSFragger -> FragSpecLib -> FragDIA
        r_dia = await client.get("/api/workflows/DIA-EmpLib")
        assert r_dia.status_code == 200
        dia_params = r_dia.json()["params"]
        dia_params["database.db-path"] = "/databases/fgcz_9606_HUMAN_swissprot_2026_withDecoys.fasta"
        r_dia_prev = await client.post(
            "/api/execution/preview",
            json={
                "jobName": "Bruker_diaPASEF_v25",
                "workflowPreset": "DIA-EmpLib",
                "params": dia_params,
                "manifest": [
                    {
                        "path": "/data/bfabric/p35112/20261215_timsTOF_S1.d",
                        "experiment": "S1",
                        "bioreplicate": 1,
                        "dataType": "DIA",
                    }
                ],
                "threads": 16,
                "ramGb": 64,
            },
        )
        assert r_dia_prev.status_code == 200
        dia_step_tools = [s["tool"] for s in r_dia_prev.json()["pipeline_steps"]]
        assert any(t.startswith("diaTracer") for t in dia_step_tools)
        assert any(t.startswith("MSFragger") for t in dia_step_tools)
        assert any(t.startswith("FragSpecLib") for t in dia_step_tools)
        assert any(t.startswith("FragDIA") for t in dia_step_tools)

        # 4. Verify legacy FragPipe v24.0 .workflow import automatically migrates retired keys cleanly
        legacy_v24_text = (
            "# Workflow: LegacyV24\n"
            "workflow.saved-with-ver=24.0\n"
            "msfragger.run-msfragger=true\n"
            "crystalc.run-crystalc=true\n"
            "freequant.run-freequant=true\n"
            "ptmprophet.run-ptmprophet=true\n"
            "diann.run-dia-nn=true\n"
            "fragpipe-config.bin-diann=/old/diann\n"
        )
        r_imp = await client.post(
            "/api/workflows/parse",
            json={"name": "Legacy_v24_Import", "content": legacy_v24_text},
        )
        assert r_imp.status_code == 200
        migrated_params = r_imp.json()["params"]
        assert "crystalc.run-crystalc" not in migrated_params
        assert "freequant.run-freequant" not in migrated_params
        assert "ptmprophet.run-ptmprophet" not in migrated_params
        assert "diann.run-dia-nn" not in migrated_params
        assert "fragpipe-config.bin-diann" not in migrated_params


async def test_v25_workflow_selection_applies_all_domain_specific_settings() -> None:
    """Verify selecting diverse FragPipe v25.0 presets populates every domain-specific parameter, mod, and summary."""
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. DIA-PredLib (new flagship v25.0 library-free DIA workflow: MSFragger OFF, FragCast PredLib ON, FragDIA 2-pass ON)
        r_pred = await client.get("/api/workflows/DIA-PredLib")
        assert r_pred.status_code == 200
        pred_wf = r_pred.json()
        pp = pred_wf["params"]
        assert pp["msfragger.run-msfragger"] == "false"
        assert pp["run-validation-tab"] == "false"
        assert pp["pred-spec-lib.run-pred-spec-lib"] == "true"
        assert pp["pred-spec-lib.output-format"] == "parquet"
        assert pp["dia.run-dia-quant"] == "true"
        assert pp["fragdia.run-fragdia"] == "true"
        assert pp["fragdia.two-pass"] == "true"
        assert pred_wf["recommendedDataType"] == "DIA"

        # 2. Nonspecific-HLA-denovo (new v25.0 FragNovo de novo workflow)
        r_denovo = await client.get("/api/workflows/Nonspecific-HLA-denovo")
        assert r_denovo.status_code == 200
        dn = r_denovo.json()["params"]
        assert dn["fragnovo.run-fragnovo"] == "true"
        assert dn["msfragger.search_enzyme_name_1"] == "nonspecific"

        # 3. TMT35-Astral-HR (new v25.0 Orbitrap Astral ZOOM-HR 35-plex workflow)
        r_astral = await client.get("/api/workflows/TMT35-Astral-HR")
        assert r_astral.status_code == 200
        ap = r_astral.json()["params"]
        assert ap["tmtintegrator.run-tmtintegrator"] == "true"
        assert ap["tmtintegrator.channel_num"] == "TMT-35"
        assert ap["tmtintegrator.quant_level"] == "4"

        # 4. Open Search preset (v25.0: PeptideProphet + PTM-Shepherd under Special Reports)
        r_open = await client.get("/api/workflows/Open")
        assert r_open.status_code == 200
        open_wf = r_open.json()
        op = open_wf["params"]
        assert op["msfragger.precursor_mass_lower"] == "-150"
        assert op["msfragger.precursor_mass_upper"] == "500"
        assert op["msfragger.precursor_mass_units"] == "0"
        assert op["peptide-prophet.run-peptide-prophet"] == "true"
        assert op["percolator.run-percolator"] == "false"
        assert op["ptmshepherd.run-shepherd"] == "true"
        assert "<p" not in open_wf["cleanDescription"]
        assert "special-reports" in [g["tab_id"] for g in open_wf["configuredGroups"]]

        # 5. MultiplexedDIA-EmpLib (plexDIA in FragDIA)
        r_plex = await client.get("/api/workflows/MultiplexedDIA-EmpLib")
        assert r_plex.status_code == 200
        px = r_plex.json()["params"]
        assert px["fragdia.run-fragdia"] == "true"
        assert px["fragdia.run-plex"] == "true"
        assert px["fragdia.light"] == "K0;R0"
        assert "K8.014199" in px["fragdia.heavy"]
