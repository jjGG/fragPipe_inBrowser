"""FastAPI application for FragPipe-in-Browser (fragpipe-web)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import TYPE_CHECKING, Annotated, Any

if TYPE_CHECKING:
    from collections.abc import AsyncIterator

import httpx
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, PlainTextResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .core import fasta_manager, local_data
from .core.docker_runner import (
    HOST_JOBS_ROOT,
    JOB_MANAGER,
    JobSubmissionRequest,
    build_execution_preview,
    detect_runtime_info,
)
from .core.equivalence import compare_manifests, compare_workflows
from .core.fasta_manager import (
    COMMON_UNIPROT_ORGANISMS,
    FastaOptions,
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
    TmtChannelRow,
    parse_manifest_text,
    parse_tmt_annotation_text,
    sanitize_experiment_name,
    save_manifest,
    serialize_manifest_text,
    serialize_tmt_annotation,
)
from .core.workflows import (
    CATALOG,
    COMMON_VARIABLE_MOD_PRESETS,
    FRAGPIPE_TABS,
    QUANT_LABELS,
    QUANT_STEPS,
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
    title="FragPipe-in-Browser v25.0",
    version="0.2.0",
    description=(
        "Browser GUI backend for Nesvilab FragPipe v25.0 headless Docker execution using local "
        "files."
    ),
)


class WorkflowTextPayload(BaseModel):
    """Text and display name of an imported workflow."""

    content: str
    name: str = "Imported"


class WorkflowExportPayload(BaseModel):
    """Edited parameters and modification tables to export."""

    workflow_name: str = Field("Custom", alias="workflowName")
    params: dict[str, Any]
    var_mods: list[ModEntry] | None = Field(None, alias="varMods")
    fix_mods: list[ModEntry] | None = Field(None, alias="fixMods")

    model_config = {"populate_by_name": True}


class ManifestTextPayload(BaseModel):
    """Text of an imported file manifest."""

    content: str


class ManifestExportPayload(BaseModel):
    """Manifest rows in the requested file order."""

    rows: list[ManifestRow]


class ManifestSavePayload(ManifestExportPayload):
    """Manifest rows and a destination in the configured work folder."""

    workflow_name: str = Field(alias="workflowName")
    folder: str = str(local_data.WORK_BROWSER_ROOT)
    filename: str | None = None


class WorkFolderCreatePayload(BaseModel):
    """Parent folder and name for a new work subfolder."""

    folder: str
    name: str


class TmtAnnotationInspectPayload(BaseModel):
    """Experiment name and LC-MS run paths for checking a plex folder's *annotation.txt."""

    experiment: str = "Plex1"
    paths: list[str]


class TmtAnnotationSavePayload(TmtAnnotationInspectPayload):
    """Channel assignments to write as *annotation.txt inside a TMT plex folder."""

    rows: list[TmtChannelRow]


class EquivalenceComparePayload(BaseModel):
    """Pair of workflows with optional matching manifests."""

    reference_workflow: str = Field(..., alias="referenceWorkflow")
    candidate_workflow: str = Field(..., alias="candidateWorkflow")
    reference_manifest: str | None = Field(None, alias="referenceManifest")
    candidate_manifest: str | None = Field(None, alias="candidateManifest")

    model_config = {"populate_by_name": True}


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    """Report the target version and loaded resource counts."""
    return {
        "status": "ok",
        "service": "fragpipe-web",
        "fragpipe_version": "25.0",
        "workflows_loaded": len(CATALOG.workflows),
        "parameters_indexed": len(CATALOG.schema),
    }


@app.get("/api/config/runtime")
def get_runtime_config() -> dict[str, Any]:
    """Report local folders, worker configuration and tool metadata."""
    return detect_runtime_info()


@app.get("/api/schema")
def get_ui_schema() -> dict[str, Any]:
    """Return the form definitions for the workflow editor."""
    return {
        "tabs": FRAGPIPE_TABS,
        "enzymes": [e.model_dump() for e in CATALOG.enzymes],
        "quantLabels": QUANT_LABELS,
        "commonVarMods": COMMON_VARIABLE_MOD_PRESETS,
        "parameters": [p.model_dump() for p in CATALOG.schema],
    }


@app.get("/api/workflows")
def list_workflows() -> list[dict[str, Any]]:
    """List built-in presets in the desktop selector order."""
    return [s.model_dump() for s in CATALOG.summaries]


@app.get("/api/workflows/{name}")
def get_workflow_preset(name: str) -> dict[str, Any]:
    """Load a preset with its settings and modification tables."""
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
        "varMods": [
            m.model_dump(by_alias=True)
            for m in parse_mods_table(params.get("msfragger.table.var-mods", ""))
        ],
        "fixMods": [
            m.model_dump(by_alias=True)
            for m in parse_mods_table(params.get("msfragger.table.fix-mods", ""))
        ],
        "activeTools": detect_active_tools(params),
        "configuredGroups": [g.model_dump() for g in CATALOG.summarize_configured_groups(params)],
    }


@app.post("/api/workflows/parse")
def parse_uploaded_workflow(payload: WorkflowTextPayload) -> dict[str, Any]:
    # Merge migrated keys on top of v25.0 LFQ-MBR defaults (WorkflowDefaults.fillMissing)
    """Import user properties over the current workflow defaults."""
    base = dict(CATALOG.workflows.get("LFQ-MBR", {}))
    parsed = migrate_legacy_workflow_dict(parse_workflow_text(payload.content))
    if sum(parsed.get(key) == "true" for key in QUANT_STEPS) > 1:
        raise HTTPException(status_code=400, detail="Only one quantification step can run.")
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
        "varMods": [
            m.model_dump(by_alias=True)
            for m in parse_mods_table(base.get("msfragger.table.var-mods", ""))
        ],
        "fixMods": [
            m.model_dump(by_alias=True)
            for m in parse_mods_table(base.get("msfragger.table.fix-mods", ""))
        ],
        "activeTools": detect_active_tools(base),
        "configuredGroups": [g.model_dump() for g in CATALOG.summarize_configured_groups(base)],
    }


@app.post("/api/workflows/export", response_class=PlainTextResponse)
def export_workflow_file(payload: WorkflowExportPayload) -> str:
    """Serialize a portable workflow with the edited modifications."""
    params = dict(payload.params)
    if not params.get("database.db-path"):
        params.pop("database.db-path", None)
    if payload.var_mods is not None:
        params["msfragger.table.var-mods"] = serialize_mods_table(payload.var_mods)
    if payload.fix_mods is not None:
        params["msfragger.table.fix-mods"] = serialize_mods_table(payload.fix_mods)
    normalized = normalize_gui_invariants(params)
    return serialize_workflow_text(normalized, workflow_name=payload.workflow_name)


@app.post("/api/manifest/parse")
def parse_uploaded_manifest(payload: ManifestTextPayload) -> dict[str, Any]:
    """Read a tab-separated manifest into editable rows."""
    rows = parse_manifest_text(payload.content)
    return {"rows": [r.model_dump(by_alias=True) for r in rows]}


@app.post("/api/manifest/export", response_class=PlainTextResponse)
def export_manifest_file(payload: ManifestExportPayload) -> str:
    """Format the selected files for the headless runner."""
    return serialize_manifest_text(payload.rows)


@app.post("/api/manifest/save")
def save_manifest_file(payload: ManifestSavePayload) -> dict[str, str]:
    """Write a manifest in the configured work folder and return its host path."""
    root = JOB_MANAGER.jobs_root
    try:
        folder = local_data.resolve_work_folder(payload.folder, root)
        saved = save_manifest(folder, payload.filename or payload.workflow_name, payload.rows)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Could not save manifest. {exc}") from exc
    return {"path": str(Path(HOST_JOBS_ROOT or root) / saved.relative_to(root))}


@app.post("/api/tmt/annotation/inspect")
def inspect_tmt_annotation_file(payload: TmtAnnotationInspectPayload) -> dict[str, Any]:
    """Inspect a TMT plex directory and load any existing single *annotation.txt file."""
    try:
        plex_dir = local_data.plex_directory(payload.paths)
        existing = local_data.find_plex_annotation(plex_dir)
        rows = (
            [r.model_dump() for r in parse_tmt_annotation_text(existing.read_text("utf-8"))]
            if existing
            else []
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "folder": local_data.display_data_path(plex_dir),
        "path": local_data.display_data_path(existing) if existing else None,
        "rows": rows,
    }


@app.post("/api/tmt/annotation/save")
def save_tmt_annotation_file(payload: TmtAnnotationSavePayload) -> dict[str, str]:
    """Write *annotation.txt directly in the experiment's LC-MS plex folder."""
    if not payload.rows:
        raise HTTPException(status_code=400, detail="Provide at least one TMT channel row.")
    exp = sanitize_experiment_name(payload.experiment) or "Plex1"
    content = serialize_tmt_annotation(payload.rows)
    try:
        plex_dir = local_data.plex_directory(payload.paths)
        saved = local_data.write_plex_annotation(plex_dir, exp, content)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except OSError as exc:
        raise HTTPException(
            status_code=500, detail=f"Could not save annotation file. {exc}"
        ) from exc
    return {"path": local_data.display_data_path(saved), "content": content}


@app.post("/api/equivalence/compare")
def compare_gui_vs_web_configs(payload: EquivalenceComparePayload) -> dict[str, Any]:
    """Compare effective settings and optional sample assignments."""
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
    """Return launch arguments and preflight checks without starting a job."""
    previous = JOB_MANAGER.get_job(req.resume_job_id or "") if req.resume else None
    job_dir = Path(previous.job_dir) if previous else None
    plan = build_execution_preview(req, JOB_MANAGER.jobs_root, job_dir)
    return plan.model_dump(by_alias=True)


@app.post("/api/jobs")
async def submit_job(req: JobSubmissionRequest) -> dict[str, Any]:
    """Validate inputs and schedule a new or resumed job."""
    try:
        record = await JOB_MANAGER.submit_job(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return record.model_dump()


@app.get("/api/jobs")
def list_jobs() -> list[dict[str, Any]]:
    """List jobs from this server session, most recent first."""
    return [j.model_dump() for j in JOB_MANAGER.list_jobs()]


@app.get("/api/jobs/{job_id}")
def get_job_details(job_id: str) -> dict[str, Any]:
    """Return status, files and logs for a job."""
    job = JOB_MANAGER.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    return job.model_dump()


@app.post("/api/jobs/{job_id}/cancel")
async def cancel_running_job(job_id: str) -> dict[str, Any]:
    """Request cancellation and return the final job state."""
    job = await JOB_MANAGER.cancel_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    return job.model_dump()


@app.get("/api/jobs/{job_id}/stream")
async def stream_job_console(job_id: str) -> StreamingResponse:
    """Send log lines and a final status as server-sent events."""
    job = JOB_MANAGER.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")

    queue = JOB_MANAGER.subscribe(job_id)

    async def event_generator() -> AsyncIterator[str]:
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
    """Serve a file from the requested job directory."""
    job = JOB_MANAGER.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    base_dir = Path(job.job_dir).resolve()
    target = (base_dir / file_path).resolve()
    if not target.is_relative_to(base_dir) or not target.is_file():
        raise HTTPException(status_code=404, detail="Output file not found")
    return FileResponse(target, filename=target.name)


@app.get("/api/data")
def browse_local_data(
    folder: str = "/data", kind: local_data.FileKind = "runs", recursive: bool = False
) -> list[local_data.Entry]:
    """List a directory under the configured local data root."""
    try:
        return local_data.list_folder(folder, kind, recursive)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except OSError as exc:
        raise HTTPException(
            status_code=404,
            detail=f"Cannot read {folder}. Check FRAGPIPE_DATA_DIR in .env and folder permissions.",
        ) from exc


@app.get("/api/work")
def browse_work_folder(folder: str = str(local_data.WORK_BROWSER_ROOT)) -> list[local_data.Entry]:
    """Browse server-side destinations for saving a manifest."""
    try:
        return local_data.list_work_folder(folder, JOB_MANAGER.jobs_root)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except OSError as exc:
        raise HTTPException(status_code=404, detail=f"Cannot read work folder {folder}.") from exc


@app.post("/api/work/folders", status_code=201)
def create_work_folder(payload: WorkFolderCreatePayload) -> dict[str, str]:
    """Create a subfolder in the configured work directory."""
    try:
        path = local_data.create_work_folder(payload.folder, payload.name, JOB_MANAGER.jobs_root)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileExistsError as exc:
        raise HTTPException(
            status_code=409, detail="That name already exists in this folder."
        ) from exc
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Could not create folder. {exc}") from exc
    return {"path": path}


def _local_fasta(path: str) -> Path:
    try:
        return local_data.resolve_fasta(path, fasta_manager.DEFAULT_DB_WORKSPACE)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/fasta/uniprot-presets")
def get_uniprot_organism_presets() -> list[dict[str, str]]:
    """List common organisms for the optional UniProt download."""
    return COMMON_UNIPROT_ORGANISMS


@app.get("/api/fasta/prepared")
def get_prepared_fastas() -> list[dict[str, Any]]:
    """List prepared databases available for reuse."""
    return [
        item.model_dump()
        for item in list_prepared_fastas(workspace_dir=fasta_manager.DEFAULT_DB_WORKSPACE)
    ]


@app.post("/api/fasta/upload-local")
async def upload_and_prepare_local_fasta(
    file: Annotated[UploadFile, File()],
    add_decoys: bool = Form(True),
    add_contaminants: bool = Form(True),
    contaminant_set: str = Form("crap118"),
    add_irt: bool = Form(False),
    decoy_prefix: str = Form("rev_"),
) -> dict[str, Any]:
    """Build a database from a browser upload."""
    raw_bytes = await file.read()
    fname = file.filename or "local_upload.fasta"
    try:
        fasta_text = decode_uploaded_fasta_bytes(raw_bytes, fname)
        info = build_prepared_fasta(
            raw_fasta_text=fasta_text,
            base_name=fname,
            source_type="local_upload",
            source_label=f"Local upload ({fname})",
            options=FastaOptions.model_validate(
                {
                    "add_decoys": add_decoys,
                    "add_contaminants": add_contaminants,
                    "contaminant_set": contaminant_set,
                    "add_irt": add_irt,
                    "decoy_prefix": decoy_prefix,
                }
            ),
            workspace_dir=fasta_manager.DEFAULT_DB_WORKSPACE,
        )
        return info.model_dump()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/fasta/prepare-server-path")
def prepare_existing_server_fasta(payload: ServerPathPrepareRequest) -> dict[str, Any]:
    """Build a database from a file under the configured root."""
    src = _local_fasta(payload.source_path)
    try:
        fasta_text = decode_uploaded_fasta_bytes(src.read_bytes(), src.name)
        info = build_prepared_fasta(
            raw_fasta_text=fasta_text,
            base_name=src.name,
            source_type="server_path",
            source_label=f"Server path ({src.name})",
            options=payload,
            workspace_dir=fasta_manager.DEFAULT_DB_WORKSPACE,
        )
        return info.model_dump()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/fasta/download-uniprot")
async def download_uniprot_and_prepare(payload: UniprotDownloadRequest) -> dict[str, Any]:
    """Fetch the requested records and prepare a local database."""
    try:
        info = await download_and_prepare_uniprot_fasta(
            payload,
            workspace_dir=fasta_manager.DEFAULT_DB_WORKSPACE,
        )
        return info.model_dump()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=502, detail=f"Failed to reach UniProt REST API: {exc}"
        ) from exc


@app.get("/api/fasta/inspect")
def inspect_server_fasta(
    path: str,
    decoy_prefix: str = Query(default="rev_", alias="decoyPrefix"),
) -> dict[str, Any]:
    """Summarize sequences and decoy labels in a selected database."""
    target = _local_fasta(path)
    records = parse_fasta_records(decode_uploaded_fasta_bytes(target.read_bytes(), target.name))
    return inspect_fasta_records(records, decoy_prefix=decoy_prefix)


@app.get("/api/fasta/files/{filename}")
def download_prepared_fasta_file(filename: str) -> FileResponse:
    """Serve a prepared database from the database workspace."""
    base_dir = fasta_manager.DEFAULT_DB_WORKSPACE.resolve()
    target = (base_dir / filename).resolve()
    if not target.is_relative_to(base_dir) or not target.is_file():
        raise HTTPException(status_code=404, detail="Prepared FASTA file not found")
    return FileResponse(target, filename=target.name)


FRONTEND_DIST = Path(__file__).parent / "static"
app.mount(
    "/", StaticFiles(directory=str(FRONTEND_DIST), html=True, check_dir=False), name="frontend"
)
