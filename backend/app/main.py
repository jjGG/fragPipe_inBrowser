"""FastAPI application for FragPipe-in-Browser (fragpipe-web)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .core.bfabric_bridge import BFABRIC_BRIDGE
from .core.docker_runner import (
    JOB_MANAGER,
    JobSubmissionRequest,
    build_execution_preview,
    detect_runtime_info,
)
from .core import fasta_manager
from .core.equivalence import compare_manifests, compare_workflows
from .core.fasta_manager import (
    COMMON_UNIPROT_ORGANISMS,
    ServerPathPrepareRequest,
    UniprotDownloadRequest,
    build_prepared_fasta,
    decode_uploaded_fasta_bytes,
    download_and_prepare_uniprot_fasta,
    inspect_fasta_records,
    list_prepared_fastas,
    parse_fasta_records,
)
from .core.manifest import (
    ManifestRow,
    parse_manifest_text,
    serialize_manifest_text,
)
from .core.workflows import (
    CATALOG,
    COMMON_VARIABLE_MOD_PRESETS,
    FRAGPIPE_TABS,
    QUANT_LABELS,
    ModEntry,
    clean_workflow_description,
    detect_active_tools,
    infer_workflow_lcms_mode,
    migrate_legacy_workflow_dict,
    normalize_gui_invariants,
    parse_mods_table,
    parse_workflow_text,
    serialize_mods_table,
    serialize_workflow_text,
)

app = FastAPI(
    title="FragPipe-in-Browser v25.0 (FGCZ B-Fabric Edition)",
    version="0.2.0",
    description="Browser GUI backend for Nesvilab FragPipe v25.0 headless Docker execution and B-Fabric LIMS staging.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class WorkflowTextPayload(BaseModel):
    content: str
    name: str = "Imported"


class WorkflowExportPayload(BaseModel):
    workflow_name: str = Field("Custom", alias="workflowName")
    params: dict[str, Any]
    var_mods: list[ModEntry] | None = Field(None, alias="varMods")
    fix_mods: list[ModEntry] | None = Field(None, alias="fixMods")

    model_config = {"populate_by_name": True}


class ManifestTextPayload(BaseModel):
    content: str


class ManifestExportPayload(BaseModel):
    rows: list[ManifestRow]


class EquivalenceComparePayload(BaseModel):
    reference_workflow: str = Field(..., alias="referenceWorkflow")
    candidate_workflow: str = Field(..., alias="candidateWorkflow")
    reference_manifest: str | None = Field(None, alias="referenceManifest")
    candidate_manifest: str | None = Field(None, alias="candidateManifest")

    model_config = {"populate_by_name": True}


class StageBfabricPayload(BaseModel):
    container_id: int = Field(32410, alias="containerId")
    workunit_name: str | None = Field(None, alias="workunitName")
    token: str | None = None

    model_config = {"populate_by_name": True}


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "fragpipe-web",
        "fragpipe_version": "25.0",
        "workflows_loaded": len(CATALOG.workflows),
        "parameters_indexed": len(CATALOG.schema),
    }


@app.get("/api/config/runtime")
def get_runtime_config() -> dict[str, Any]:
    return detect_runtime_info()


@app.get("/api/schema")
def get_ui_schema() -> dict[str, Any]:
    return {
        "tabs": FRAGPIPE_TABS,
        "enzymes": [e.model_dump() for e in CATALOG.enzymes],
        "quantLabels": QUANT_LABELS,
        "commonVarMods": COMMON_VARIABLE_MOD_PRESETS,
        "parameters": [p.model_dump() for p in CATALOG.schema],
    }


@app.get("/api/workflows")
def list_workflows() -> list[dict[str, Any]]:
    return [s.model_dump() for s in CATALOG.summaries]


@app.get("/api/workflows/{name}")
def get_workflow_preset(name: str) -> dict[str, Any]:
    if name not in CATALOG.workflows:
        raise HTTPException(status_code=404, detail=f"Workflow preset '{name}' not found")
    params = dict(CATALOG.workflows[name])
    rec_dt, rec_im = infer_workflow_lcms_mode(name, params)
    return {
        "name": name,
        "cleanDescription": clean_workflow_description(params.get("workflow.description", "")),
        "recommendedDataType": rec_dt,
        "recommendedImMs": rec_im,
        "params": params,
        "varMods": [m.model_dump(by_alias=True) for m in parse_mods_table(params.get("msfragger.table.var-mods", ""))],
        "fixMods": [m.model_dump(by_alias=True) for m in parse_mods_table(params.get("msfragger.table.fix-mods", ""))],
        "activeTools": detect_active_tools(params),
        "configuredGroups": [g.model_dump() for g in CATALOG.summarize_configured_groups(params)],
    }


@app.post("/api/workflows/parse")
def parse_uploaded_workflow(payload: WorkflowTextPayload) -> dict[str, Any]:
    # Merge migrated keys on top of v25.0 LFQ-MBR defaults (WorkflowDefaults.fillMissing)
    base = dict(CATALOG.workflows.get("LFQ-MBR", {}))
    parsed = migrate_legacy_workflow_dict(parse_workflow_text(payload.content))
    base.update(parsed)
    base = normalize_gui_invariants(base)
    rec_dt, rec_im = infer_workflow_lcms_mode(payload.name, base)
    return {
        "name": payload.name,
        "cleanDescription": clean_workflow_description(base.get("workflow.description", "")),
        "recommendedDataType": rec_dt,
        "recommendedImMs": rec_im,
        "importedKeyCount": len(parsed),
        "params": base,
        "varMods": [m.model_dump(by_alias=True) for m in parse_mods_table(base.get("msfragger.table.var-mods", ""))],
        "fixMods": [m.model_dump(by_alias=True) for m in parse_mods_table(base.get("msfragger.table.fix-mods", ""))],
        "activeTools": detect_active_tools(base),
        "configuredGroups": [g.model_dump() for g in CATALOG.summarize_configured_groups(base)],
    }


@app.post("/api/workflows/export", response_class=PlainTextResponse)
def export_workflow_file(payload: WorkflowExportPayload) -> str:
    params = dict(payload.params)
    if payload.var_mods is not None:
        params["msfragger.table.var-mods"] = serialize_mods_table(payload.var_mods)
    if payload.fix_mods is not None:
        params["msfragger.table.fix-mods"] = serialize_mods_table(payload.fix_mods)
    normalized = normalize_gui_invariants(params)
    return serialize_workflow_text(normalized, workflow_name=payload.workflow_name)


@app.post("/api/manifest/parse")
def parse_uploaded_manifest(payload: ManifestTextPayload) -> dict[str, Any]:
    rows = parse_manifest_text(payload.content)
    return {"rows": [r.model_dump(by_alias=True) for r in rows]}


@app.post("/api/manifest/export", response_class=PlainTextResponse)
def export_manifest_file(payload: ManifestExportPayload) -> str:
    return serialize_manifest_text(payload.rows)


@app.post("/api/equivalence/compare")
def compare_gui_vs_web_configs(payload: EquivalenceComparePayload) -> dict[str, Any]:
    wf_report = compare_workflows(payload.reference_workflow, payload.candidate_workflow)
    man_report = (
        compare_manifests(payload.reference_manifest, payload.candidate_manifest)
        if payload.reference_manifest is not None and payload.candidate_manifest is not None
        else None
    )
    return {
        "workflow": wf_report.model_dump(),
        "manifest": man_report.model_dump() if man_report else None,
    }


@app.post("/api/execution/preview")
def preview_execution_plan(req: JobSubmissionRequest) -> dict[str, Any]:
    plan = build_execution_preview(req)
    return plan.model_dump()


@app.post("/api/jobs")
async def submit_job(req: JobSubmissionRequest) -> dict[str, Any]:
    record = await JOB_MANAGER.submit_job(req)
    return record.model_dump()


@app.get("/api/jobs")
def list_jobs() -> list[dict[str, Any]]:
    return [j.model_dump() for j in JOB_MANAGER.list_jobs()]


@app.get("/api/jobs/{job_id}")
def get_job_details(job_id: str) -> dict[str, Any]:
    job = JOB_MANAGER.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    return job.model_dump()


@app.post("/api/jobs/{job_id}/cancel")
async def cancel_running_job(job_id: str) -> dict[str, Any]:
    job = await JOB_MANAGER.cancel_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    return job.model_dump()


@app.get("/api/jobs/{job_id}/stream")
async def stream_job_console(job_id: str) -> StreamingResponse:
    job = JOB_MANAGER.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")

    queue = JOB_MANAGER.subscribe(job_id)

    async def event_generator():
        try:
            while True:
                line = await queue.get()
                if line is None:
                    final = JOB_MANAGER.get_job(job_id)
                    status = final.status if final else "COMPLETED"
                    yield f"event: done\ndata: {json.dumps({'status': status})}\n\n"
                    break
                yield f"data: {json.dumps({'line': line})}\n\n"
        finally:
            JOB_MANAGER.unsubscribe(job_id, queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/jobs/{job_id}/files/{file_path:path}")
def download_job_file(job_id: str, file_path: str) -> FileResponse:
    job = JOB_MANAGER.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    base_dir = Path(job.job_dir).resolve()
    target = (base_dir / file_path).resolve()
    if not str(target).startswith(str(base_dir)) or not target.is_file():
        raise HTTPException(status_code=404, detail="Output file not found")
    return FileResponse(target, filename=target.name)


@app.post("/api/jobs/{job_id}/stage-bfabric")
def stage_job_to_bfabric(job_id: str, payload: StageBfabricPayload) -> dict[str, Any]:
    job = JOB_MANAGER.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    wu = BFABRIC_BRIDGE.stage_job_outputs(
        job_id=job_id,
        job_dir=Path(job.job_dir),
        container_id=payload.container_id,
        workflow_preset=job.workflow_preset,
        workunit_name=payload.workunit_name,
        token=payload.token,
    )
    job.bfabric_workunit = wu
    return wu.model_dump()


@app.get("/api/bfabric/session")
def get_bfabric_session(
    token: str | None = None,
    container_id: int | None = Query(default=32410, alias="containerId"),
    user: str | None = None,
) -> dict[str, Any]:
    return BFABRIC_BRIDGE.resolve_session(token=token, container_id=container_id, user_login=user).model_dump()


@app.get("/api/bfabric/containers")
def list_bfabric_containers() -> list[dict[str, Any]]:
    return BFABRIC_BRIDGE.list_containers()


@app.get("/api/bfabric/resources")
def list_bfabric_resources(
    container_id: int | None = Query(default=None, alias="containerId"),
) -> list[dict[str, Any]]:
    return [r.model_dump() for r in BFABRIC_BRIDGE.list_input_resources(container_id)]


@app.get("/api/bfabric/fasta")
def list_fgcz_fasta_databases() -> list[dict[str, Any]]:
    return [d.model_dump() for d in BFABRIC_BRIDGE.list_fasta_databases()]


@app.get("/api/fasta/uniprot-presets")
def get_uniprot_organism_presets() -> list[dict[str, str]]:
    return COMMON_UNIPROT_ORGANISMS


@app.get("/api/fasta/prepared")
def get_prepared_fastas() -> list[dict[str, Any]]:
    return [item.model_dump() for item in list_prepared_fastas(workspace_dir=fasta_manager.DEFAULT_DB_WORKSPACE)]


@app.post("/api/fasta/upload-local")
async def upload_and_prepare_local_fasta(
    file: UploadFile = File(...),
    add_decoys: bool = Form(True),
    add_contaminants: bool = Form(True),
    contaminant_set: str = Form("crap118"),
    add_irt: bool = Form(False),
    decoy_prefix: str = Form("rev_"),
) -> dict[str, Any]:
    raw_bytes = await file.read()
    fname = file.filename or "local_upload.fasta"
    try:
        fasta_text = decode_uploaded_fasta_bytes(raw_bytes, fname)
        info = build_prepared_fasta(
            raw_fasta_text=fasta_text,
            base_name=fname,
            source_type="local_upload",
            source_label=f"Local upload ({fname})",
            add_decoys=add_decoys,
            add_contaminants=add_contaminants,
            contaminant_set=contaminant_set,
            add_irt=add_irt,
            decoy_prefix=decoy_prefix,
            workspace_dir=fasta_manager.DEFAULT_DB_WORKSPACE,
        )
        return info.model_dump()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/fasta/prepare-server-path")
def prepare_existing_server_fasta(payload: ServerPathPrepareRequest) -> dict[str, Any]:
    src = Path(payload.source_path).expanduser().resolve()
    if not src.is_file():
        raise HTTPException(status_code=404, detail=f"FASTA file not found on server: {payload.source_path}")
    try:
        fasta_text = decode_uploaded_fasta_bytes(src.read_bytes(), src.name)
        info = build_prepared_fasta(
            raw_fasta_text=fasta_text,
            base_name=src.name,
            source_type="server_path",
            source_label=f"Server path ({src.name})",
            add_decoys=payload.add_decoys,
            add_contaminants=payload.add_contaminants,
            contaminant_set=payload.contaminant_set,
            add_irt=payload.add_irt,
            decoy_prefix=payload.decoy_prefix,
            workspace_dir=fasta_manager.DEFAULT_DB_WORKSPACE,
        )
        return info.model_dump()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/fasta/download-uniprot")
async def download_uniprot_and_prepare(payload: UniprotDownloadRequest) -> dict[str, Any]:
    try:
        info = await download_and_prepare_uniprot_fasta(
            payload,
            workspace_dir=fasta_manager.DEFAULT_DB_WORKSPACE,
        )
        return info.model_dump()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Failed to reach UniProt REST API: {exc}") from exc


@app.get("/api/fasta/inspect")
def inspect_server_fasta(
    path: str,
    decoy_prefix: str = Query(default="rev_", alias="decoyPrefix"),
) -> dict[str, Any]:
    target = Path(path).expanduser().resolve()
    if not target.is_file():
        raise HTTPException(status_code=404, detail=f"FASTA file does not exist on host: {path}")
    records = parse_fasta_records(decode_uploaded_fasta_bytes(target.read_bytes(), target.name))
    return inspect_fasta_records(records, decoy_prefix=decoy_prefix)


@app.get("/api/fasta/files/{filename}")
def download_prepared_fasta_file(filename: str) -> FileResponse:
    base_dir = fasta_manager.DEFAULT_DB_WORKSPACE.resolve()
    target = (base_dir / filename).resolve()
    if not str(target).startswith(str(base_dir)) or not target.is_file():
        raise HTTPException(status_code=404, detail="Prepared FASTA file not found")
    return FileResponse(target, filename=target.name)


@app.get("/api/bfabric/workunits")
def list_bfabric_workunits() -> list[dict[str, Any]]:
    return [w.model_dump() for w in BFABRIC_BRIDGE.list_workunits()]


# Serve compiled frontend SPA when built (for unified Docker / B-Fabric deployment)
FRONTEND_DIST = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="frontend")
