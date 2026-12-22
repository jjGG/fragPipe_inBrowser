"""Automated unit & integration tests for the FragPipe-in-Browser v25.0 Python engine."""

from __future__ import annotations

from typing import TYPE_CHECKING
from unittest.mock import AsyncMock

import httpx

from fragpipe_web import main
from fragpipe_web.core import fasta_manager, local_data
from fragpipe_web.core.docker_runner import JOB_MANAGER
from fragpipe_web.main import app

if TYPE_CHECKING:
    from pathlib import Path

    import pytest


async def test_health_and_configuration() -> None:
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

        assert len((await client.get("/api/workflows")).json()) == 74


async def test_simulated_v25_job(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        r_wf = await client.get("/api/workflows/LFQ-MBR")
        assert r_wf.status_code == 200
        wf_payload = r_wf.json()
        assert "MSFragger" in wf_payload["activeTools"]
        assert "MSBooster (FragCast)" in wf_payload["activeTools"]
        assert "IonQuant" in wf_payload["activeTools"]

        monkeypatch.setattr(local_data, "DATA_ROOT", tmp_path)
        work_dir = tmp_path / "results"
        monkeypatch.setattr(JOB_MANAGER, "jobs_root", work_dir)
        for name in ("a.raw", "b.mzML", "reference.fasta"):
            (tmp_path / name).touch()
        r_res = await client.get("/api/data")
        assert r_res.status_code == 200
        assert len(r_res.json()) == 2
        work_dir.mkdir()

        params = wf_payload["params"]
        params["database.db-path"] = "/data/reference.fasta"
        manifest = [
            {"path": item["path"], "experiment": "control", "bioreplicate": i, "dataType": "DDA"}
            for i, item in enumerate(r_res.json(), 1)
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
        }

        r_prev = await client.post("/api/execution/preview", json=job_req)
        assert r_prev.status_code == 200
        prev = r_prev.json()
        assert "--headless" in prev["headless_cli"]
        assert "--resume" in prev["headless_cli"]
        assert "--config-tools-folder" not in prev["headless_cli"]
        assert "fragpipe-headless:25.0" in prev["docker_cli"]
        assert len(prev["validation_issues"]) == 0
        assert any(step["tool"].startswith("MSFragger") for step in prev["pipeline_steps"])
        assert any(step["tool"].startswith("FragViz") for step in prev["pipeline_steps"])
        # 5. Submit simulated job and await completion
        job_req["resume"] = False
        r_sub = await client.post("/api/jobs", json=job_req)
        assert r_sub.status_code == 200
        job_id = r_sub.json()["job_id"]

        stream = await client.get(f"/api/jobs/{job_id}/stream")
        assert "event: done" in stream.text
        assert "COMPLETED" in stream.text
        final_job = (await client.get(f"/api/jobs/{job_id}")).json()
        resume_req = {
            **job_req,
            "resume": True,
            "resumeJobId": job_id,
            "outputFolder": "/work/ignored",
        }
        resumed_preview = await client.post("/api/execution/preview", json=resume_req)
        assert final_job["job_dir"] in resumed_preview.json()["docker_cli"]
        assert (await client.get("/api/jobs")).json()[0]["job_id"] == job_id
        assert (await client.post(f"/api/jobs/{job_id}/cancel")).json()["status"] == "COMPLETED"
        assert (await client.get(f"/api/jobs/{job_id}/files/absent")).status_code == 404
        assert final_job["status"] == "COMPLETED"
        output = await client.get(f"/api/jobs/{job_id}/files/output/combined_protein.tsv")
        assert output.status_code == 200
        assert output.text.startswith("Protein")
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
        tmt_params["database.db-path"] = "/data/reference.fasta"

        r_tmt_prev = await client.post(
            "/api/execution/preview",
            json={
                "jobName": "TMT16_Phospho_v25_Test",
                "workflowPreset": "TMT16-phospho",
                "params": tmt_params,
                "manifest": [
                    {
                        "path": "/data/p34805/Plex1/Frac01.raw",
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
            },
        )
        assert r_tmt_prev.status_code == 200
        tmt_plan = r_tmt_prev.json()
        assert "Plex1/annotation.txt" in tmt_plan["tmt_annotations"]
        assert "134N Bridge_Plex1" in tmt_plan["tmt_annotations"]["Plex1/annotation.txt"]
        assert "TMT-Integrator" in tmt_plan["active_tools"]
        assert "PTMProphet-rs" in tmt_plan["active_tools"]
        assert "--dry-run" in tmt_plan["headless_cli"]

        # 3. Verify DIA-EmpLib pipeline DAG with Bruker .d input auto-triggers diaTracer ->
        # MSFragger -> FragSpecLib -> FragDIA
        r_dia = await client.get("/api/workflows/DIA-EmpLib")
        assert r_dia.status_code == 200
        dia_params = r_dia.json()["params"]
        dia_params["database.db-path"] = "/data/reference.fasta"
        r_dia_prev = await client.post(
            "/api/execution/preview",
            json={
                "jobName": "Bruker_diaPASEF_v25",
                "workflowPreset": "DIA-EmpLib",
                "params": dia_params,
                "manifest": [
                    {
                        "path": "/data/p35112/20261215_timsTOF_S1.d",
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

        # 4. Verify legacy FragPipe v24.0 .workflow import automatically migrates retired keys
        # cleanly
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
    """Verify selecting diverse FragPipe v25.0 presets populates every domain-specific
    parameter, mod, and summary."""
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. DIA-PredLib (new flagship v25.0 library-free DIA workflow: MSFragger OFF, FragCast
        # PredLib ON, FragDIA 2-pass ON)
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


async def test_invalid_requests() -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        for path in (
            "jobs/missing",
            "jobs/missing/files/log",
            "jobs/missing/stream",
            "workflows/missing",
            "data?folder=absent",
            "fasta/files/missing",
        ):
            assert (await client.get("/api/" + path)).status_code == 404
        assert (await client.post("/api/jobs/missing/cancel")).status_code == 404
        assert (await client.get("/api/data?folder=..")).status_code == 400
        assert (await client.get("/api/fasta/inspect?path=../file.fa")).status_code == 400
        resp = await client.post(
            "/api/jobs", json={"params": {}, "manifest": [], "executionMode": "simulate"}
        )
        assert resp.status_code == 400


async def test_manifest_and_workflow_comparison() -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        conflict = "dia.run-dia-quant=true\ntmtintegrator.run-tmtintegrator=true"
        rejected = await client.post("/api/workflows/parse", json={"content": conflict})
        assert rejected.status_code == 400
        assert "Only one quantification" in rejected.json()["detail"]
        data = {
            "content": (
                "\ufeff# files\n/\n\tignored\nbad.raw\tA\tbad\n"
                "DIA.raw\tA\t 1 \nWWA.raw\nDDA.raw\nother.raw"
            )
        }
        rows = (await client.post("/api/manifest/parse", json=data)).json()
        text = (await client.post("/api/manifest/export", json=rows)).text
        assert text == "DIA.raw\tA\t1\tDIA\nWWA.raw\t\t\tDDA+\nDDA.raw\t\t\tDDA\nother.raw\t\t\tDDA"
        data = {"referenceWorkflow": "a=1", "candidateWorkflow": "a=1"}
        result = await client.post("/api/equivalence/compare", json=data)
        assert result.json()["manifest"] is None
        data.update(referenceManifest=text, candidateManifest=text)
        result = await client.post("/api/equivalence/compare", json=data)
        assert result.json()["manifest"] is not None
        params = {"x": "1", "database.db-path": "/data/db.fasta"}
        result = await client.post("/api/workflows/export", json={"params": params})
        assert "x=1" in result.text
        assert "database.db-path=/data/db.fasta" in result.text


async def test_run_output_folder_must_exist(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(JOB_MANAGER, "jobs_root", tmp_path)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        data: dict[str, object] = {
            "params": {},
            "manifest": [],
            "executionMode": "simulate",
            "outputFolder": "/work/absent",
        }
        preview = await client.post("/api/execution/preview", json=data)
        issues = preview.json()["validation_issues"]
        assert any(issue["target"] == "outputFolder" for issue in issues)
        assert (await client.post("/api/jobs", json=data)).status_code == 400
        assert not (tmp_path / "absent").exists()


async def test_save_manifest_to_configured_work_folder(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    work_dir = tmp_path / "work"
    work_dir.mkdir()
    (work_dir / "manifests").mkdir()
    (work_dir / "linked").symlink_to(tmp_path)
    (work_dir / ".hidden.fp-manifest").touch()
    (work_dir / "report.tsv").touch()
    monkeypatch.setattr(JOB_MANAGER, "jobs_root", work_dir)
    monkeypatch.setattr(main, "HOST_JOBS_ROOT", "")
    data = {"workflowName": "LFQ-MBR", "rows": [{"path": "/data/a.raw", "bioreplicate": 1}]}
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        saved = await client.post("/api/manifest/save", json=data)
        first = work_dir / "LFQ-MBR.fp-manifest"
        assert saved.json() == {"path": str(first)}
        assert first.read_bytes() == b"/data/a.raw\t\t1\tDDA"

        monkeypatch.setattr(main, "HOST_JOBS_ROOT", "/host/work")
        repeated = await client.post("/api/manifest/save", json={**data, "rows": []})
        assert repeated.json() == {"path": "/host/work/LFQ-MBR (2).fp-manifest"}
        assert (work_dir / "LFQ-MBR (2).fp-manifest").read_bytes() == b""
        assert first.read_bytes() == b"/data/a.raw\t\t1\tDDA"

        listing = await client.get("/api/work")
        assert [entry["path"] for entry in listing.json()] == [
            "/work/manifests",
            "/work/LFQ-MBR (2).fp-manifest",
            "/work/LFQ-MBR.fp-manifest",
        ]
        nested = {**data, "folder": "/work/manifests", "filename": "Run 1.fp-manifest"}
        saved = await client.post("/api/manifest/save", json=nested)
        assert saved.json() == {"path": "/host/work/manifests/Run 1.fp-manifest"}
        assert (work_dir / "manifests/Run 1.fp-manifest").read_bytes() == first.read_bytes()

        for folder in ("/elsewhere", "/work/../elsewhere", "/work/linked", "/work/invalid\0name"):
            assert (await client.get("/api/work", params={"folder": folder})).status_code == 400
            assert (
                await client.post("/api/manifest/save", json={**nested, "folder": folder})
            ).status_code == 400
        missing_folder = {"folder": "/work/missing"}
        assert (await client.get("/api/work", params=missing_folder)).status_code == 404
        missing = await client.post("/api/manifest/save", json={**nested, **missing_folder})
        assert missing.status_code == 500
        assert not (work_dir / "missing").exists()
        assert not (tmp_path / "Run 1.fp-manifest").exists()

        monkeypatch.setattr(JOB_MANAGER, "jobs_root", first)
        failed = await client.post("/api/manifest/save", json=data)
        assert failed.status_code == 500
        assert "Could not save manifest" in failed.json()["detail"]


async def test_create_work_subfolder(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    work_dir = tmp_path / "work"
    work_dir.mkdir()
    (work_dir / "linked").symlink_to(tmp_path)
    monkeypatch.setattr(JOB_MANAGER, "jobs_root", work_dir)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        endpoint = "/api/work/folders"
        data = {"folder": "/work", "name": "DIA results"}
        created = await client.post(endpoint, json=data)
        assert created.status_code == 201
        assert created.json() == {"path": "/work/DIA results"}
        assert (work_dir / "DIA results").is_dir()
        assert (await client.post(endpoint, json=data)).status_code == 409
        for name in (" ", "..", "nested/folder", "nested\\folder"):
            invalid = await client.post(endpoint, json={**data, "name": name})
            assert invalid.status_code == 400
        for parent in ("/work/..", "/work/linked"):
            invalid = await client.post(endpoint, json={**data, "folder": parent})
            assert invalid.status_code == 400
        unavailable = await client.post(endpoint, json={**data, "folder": "/work/missing"})
        assert unavailable.status_code == 500
        assert not (tmp_path / "DIA results").exists()


async def test_local_database_api(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(local_data, "DATA_ROOT", tmp_path)
    monkeypatch.setattr(fasta_manager, "DEFAULT_DB_WORKSPACE", tmp_path / "prepared")
    source = tmp_path / "ref.fa"
    source.touch()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        path = "/api/fasta/prepare-server-path"
        data = {"sourcePath": "/data/ref.fa", "addContaminants": False}
        assert (await client.post(path, json=data)).status_code == 400
        source.write_text(">test\nACDE\n")
        saved = (await client.post(path, json=data)).json()
        assert saved["target_sequences"] == 1
        assert (await client.get("/api/fasta/inspect?path=ref.fa")).status_code == 200
        assert (await client.get("/api/fasta/files/" + saved["filename"])).text.startswith(">test")
        assert (await client.get("/api/fasta/prepared")).json()[0]["filename"] == saved["filename"]
        resp = await client.post("/api/fasta/upload-local", files={"file": ("bad.fa", b"")})
        assert resp.status_code == 400


async def test_uniprot_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        assert (await client.get("/api/fasta/uniprot-presets")).json()
        for error, status in ((ValueError("invalid"), 400), (httpx.ConnectError("offline"), 502)):
            monkeypatch.setattr(
                main, "download_and_prepare_uniprot_fasta", AsyncMock(side_effect=error)
            )
            response = await client.post(
                "/api/fasta/download-uniprot", json={"uniprotId": "example"}
            )
            assert response.status_code == status


async def test_tmt_annotation_inspect_and_save_api(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(local_data, "DATA_ROOT", tmp_path)
    monkeypatch.setattr(local_data, "HOST_DATA", tmp_path)
    plex = tmp_path / "Plex1"
    plex.mkdir()
    (plex / "f1.raw").touch()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        assert (
            await client.post("/api/tmt/annotation/inspect", json={"paths": []})
        ).status_code == 400
        initial = await client.post(
            "/api/tmt/annotation/inspect",
            json={"experiment": "Plex1", "paths": ["/data/Plex1/f1.raw"]},
        )
        assert initial.status_code == 200
        assert initial.json() == {"folder": str(plex), "path": None, "rows": []}

        assert (
            await client.post(
                "/api/tmt/annotation/save",
                json={"experiment": "Plex1", "paths": ["/data/Plex1/f1.raw"], "rows": []},
            )
        ).status_code == 400
        assert (
            await client.post(
                "/api/tmt/annotation/save",
                json={
                    "experiment": "Plex1",
                    "paths": [],
                    "rows": [{"channel": "126", "sample": "WT_1"}],
                },
            )
        ).status_code == 400

        saved = await client.post(
            "/api/tmt/annotation/save",
            json={
                "experiment": "Plex1",
                "paths": ["/data/Plex1/f1.raw"],
                "rows": [
                    {"channel": "126", "sample": "WT 1"},
                    {"channel": "127N", "sample": "NA"},
                ],
            },
        )
        assert saved.status_code == 200
        assert saved.json() == {
            "path": str(plex / "Plex1_annotation.txt"),
            "content": "126 WT_1\n127N NA\n",
        }
        reinspected = await client.post(
            "/api/tmt/annotation/inspect",
            json={"experiment": "Plex1", "paths": ["/data/Plex1/f1.raw"]},
        )
        assert reinspected.json()["rows"] == [
            {"channel": "126", "sample": "WT_1"},
            {"channel": "127N", "sample": "NA"},
        ]

        def fail_write(*_args: object) -> object:
            message = "read-only fs"
            raise OSError(message)

        monkeypatch.setattr(local_data, "write_plex_annotation", fail_write)
        err = await client.post(
            "/api/tmt/annotation/save",
            json={
                "experiment": "Plex1",
                "paths": ["/data/Plex1/f1.raw"],
                "rows": [{"channel": "126", "sample": "WT_1"}],
            },
        )
        assert err.status_code == 500
        assert "Could not save annotation file" in err.json()["detail"]
