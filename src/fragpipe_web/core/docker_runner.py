"""Launch local Docker jobs or explicitly simulated previews and stream their logs."""

from __future__ import annotations

import asyncio
import csv
import io
import os
import shlex
import shutil
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field

from . import fasta_manager, local_data
from .manifest import (
    ExecutionPlanPreview,
    ManifestRow,
    TmtExperimentAnnotation,
    ValidationIssue,
    build_pipeline_dag_preview,
    sanitize_experiment_name,
    serialize_manifest_text,
    serialize_tmt_annotation,
    validate_inputs,
)
from .workflows import detect_active_tools, normalize_gui_invariants, serialize_workflow_text

DEFAULT_JOBS_ROOT = Path(
    os.environ.get(
        "FRAGPIPE_JOBS_DIR",
        str(Path.cwd() / "jobs_workspace"),
    )
)
# Optional host-path overrides when fragpipe-web itself runs inside Docker Compose
# and spawns sibling worker containers via /var/run/docker.sock:
HOST_JOBS_ROOT = os.environ.get("FRAGPIPE_HOST_JOBS_DIR", "").strip()
HOST_DB_WORKSPACE = os.environ.get("FRAGPIPE_HOST_DB_WORKSPACE", "").strip()

DEFAULT_DOCKER_IMAGE = os.environ.get("FRAGPIPE_DOCKER_IMAGE", "fragpipe-headless:25.0")
DEFAULT_FRAGPIPE_BIN_IN_CONTAINER = os.environ.get(
    "FRAGPIPE_CONTAINER_BIN",
    "/fragpipe_bin/current/bin/fragpipe",
)
# Note: FragPipe v25.0 bundles MSFragger 4.5, IonQuant 1.17.3, diaTracer 3.1.5, FragDIA, FragCast
# & FragNovo
# directly inside FragPipe-25.0-linux.zip and ignores --config-tools-folder (Fragpipe.java:166).
# Optional external DIA-NN can be mounted via FRAGPIPE_TOOLS_FOLDER (e.g. /opt/diann).
DEFAULT_TOOLS_FOLDER = os.environ.get("FRAGPIPE_TOOLS_FOLDER", "").strip()


class JobSubmissionRequest(BaseModel):
    """Workflow, files and runtime choices for one job."""

    job_name: str = Field("FragPipe_Analysis", alias="jobName")
    workflow_preset: str = Field("LFQ-MBR", alias="workflowPreset")
    params: dict[str, Any]
    manifest: list[ManifestRow]
    tmt_annotations: list[TmtExperimentAnnotation] = Field(
        default_factory=list[TmtExperimentAnnotation], alias="tmtAnnotations"
    )
    threads: int = Field(16, ge=0)
    ram_gb: int = Field(32, alias="ramGb", ge=0)
    dry_run: bool = Field(False, alias="dryRun")
    resume: bool = Field(False, alias="resume")
    execution_mode: Literal["docker", "local", "simulate", "auto"] = Field(
        "auto", alias="executionMode"
    )
    resume_job_id: str | None = Field(None, alias="resumeJobId")
    output_folder: str = Field(str(local_data.WORK_BROWSER_ROOT), alias="outputFolder")

    model_config = {"populate_by_name": True}


class JobOutputFile(BaseModel):
    """One downloadable file relative to a job directory."""

    name: str
    relative_path: str
    size_bytes: int


class JobStatusRecord(BaseModel):
    """Current state, console history and downloadable results."""

    job_id: str
    job_name: str
    workflow_preset: str
    status: str  # "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED"
    execution_mode: str
    dry_run: bool
    resume: bool = False
    threads: int
    ram_gb: int
    created_at: str
    finished_at: str | None = None
    job_dir: str
    docker_cli: str
    headless_cli: str
    active_tools: list[str]
    log_lines: list[str] = Field(default_factory=list[str])
    output_files: list[JobOutputFile] = Field(default_factory=list[JobOutputFile])


def resolve_local_fragpipe() -> str | None:
    """Locate a native host FragPipe CLI launcher from FRAGPIPE_LOCAL_BIN or PATH."""
    if "FRAGPIPE_LOCAL_BIN" in os.environ:
        configured = os.environ["FRAGPIPE_LOCAL_BIN"].strip()
        if not configured:
            return None
        target = Path(configured).expanduser()
        candidates = (
            (
                target / "bin" / "fragpipe.bat",
                target / "bin" / "fragpipe",
                target / "fragpipe.bat",
                target / "fragpipe",
            )
            if target.is_dir()
            else (target.with_suffix(".bat"), target)
        )
        for item in candidates:
            if item.is_file():
                return str(item)
        return None
    return shutil.which("fragpipe.bat") or shutil.which("fragpipe")


def _effective_mode(requested: str) -> str:
    """Resolve 'auto' to Docker, native local FragPipe, or Docker fallback."""
    if requested != "auto":
        return requested
    if os.environ.get("FRAGPIPE_ENABLE_DOCKER_EXEC") == "1":
        return "docker"
    if resolve_local_fragpipe() is not None:
        return "local"
    return "docker"


def _local_java_env(executable: str) -> dict[str, str] | None:
    """Prefer FragPipe's bundled Java 17 runtime over any legacy system JAVA_HOME."""
    jre = Path(executable).resolve().parent.parent / "jre"
    if not (jre / "bin").is_dir():
        return None
    env = os.environ.copy()
    env["JAVA_HOME"] = str(jre)
    env["PATH"] = f"{jre / 'bin'}{os.pathsep}{env.get('PATH', '')}".rstrip(os.pathsep)
    return env


def _local_command(job_dir: Path, req: JobSubmissionRequest, executable: str) -> list[str]:
    """Build the native host FragPipe headless command vector."""
    cmd = [
        executable,
        "--headless",
        "--workflow",
        str(job_dir / "fragpipe.workflow"),
        "--manifest",
        str(job_dir / "fragpipe-files.fp-manifest"),
        "--workdir",
        str(job_dir / "output"),
        "--threads",
        str(req.threads),
        "--ram",
        str(req.ram_gb),
    ]
    if req.resume:
        cmd.append("--resume")
    if req.dry_run:
        cmd.append("--dry-run")
    return cmd


def _docker_command(
    job_dir: Path, req: JobSubmissionRequest, jobs_root: Path
) -> tuple[list[str], list[str]]:
    """Build the argument vectors once for the preview and real subprocess."""
    headless = [
        DEFAULT_FRAGPIPE_BIN_IN_CONTAINER,
        "--headless",
        "--workflow",
        "/job/fragpipe.workflow",
        "--manifest",
        "/job/fragpipe-files.fp-manifest",
        "--workdir",
        "/job/output",
        "--threads",
        str(req.threads),
        "--ram",
        str(req.ram_gb),
    ]
    if req.resume:
        headless.append("--resume")
    if req.dry_run:
        headless.append("--dry-run")
    job = Path(HOST_JOBS_ROOT) / job_dir.relative_to(jobs_root) if HOST_JOBS_ROOT else job_dir
    job_mount = io.StringIO()
    csv.writer(job_mount, lineterminator="\n").writerow(
        ("type=bind", f"source={job}", "target=/job")
    )
    db = fasta_manager.DEFAULT_DB_WORKSPACE
    cmd = [
        "docker",
        "run",
        "--rm",
        "--pull=never",
        "--platform",
        "linux/amd64",
        "--mount",
        job_mount.getvalue().removesuffix("\n"),
        "-v",
        f"{local_data.HOST_DATA}:/data",
        "-v",
        f"{HOST_DB_WORKSPACE or db}:{db}",
    ]
    if DEFAULT_TOOLS_FOLDER:
        cmd.extend(["-v", f"{DEFAULT_TOOLS_FOLDER}:/opt/diann:ro"])
    return headless, [*cmd, DEFAULT_DOCKER_IMAGE, *headless]


def _execution_workflow(params: dict[str, str], preset: str) -> str:
    """Keep installation-specific DIA-NN paths in jobs only, never portable exports."""
    text = serialize_workflow_text(params, workflow_name=preset)
    if params.get("diann.run-diann") == "true" and params.get("diann.executable-path"):
        text += serialize_workflow_text(
            {"diann.executable-path": params["diann.executable-path"]}, apply_gui_filter=False
        )
    return text


def _local_inputs(req: JobSubmissionRequest, issues: list[ValidationIssue], *, host: bool) -> None:
    """Map local input paths to the worker or host before writing the workflow and manifest."""
    map_run = local_data.host_run if host else local_data.worker_run
    map_fasta = local_data.host_fasta if host else local_data.worker_fasta
    for row in req.manifest:
        try:
            row.path = map_run(row.path.strip())
        except ValueError as exc:
            issues.append(ValidationIssue(severity="error", target="manifest", message=str(exc)))
    key = "database.db-path"
    if path := str(req.params.get(key, "")).strip():
        try:
            req.params[key] = map_fasta(path, fasta_manager.DEFAULT_DB_WORKSPACE)
        except ValueError as exc:
            issues.append(ValidationIssue(severity="error", target=key, message=str(exc)))


def _output_parent(folder: str, jobs_root: Path) -> Path:
    parent = local_data.resolve_work_folder(folder, jobs_root)
    if not parent.is_dir():
        message = "The selected output folder is unavailable. Choose an existing work folder."
        raise ValueError(message)
    return parent


def _stage_local_tmt_annotations(
    manifest: list[ManifestRow], tmt_annotations: dict[str, str], *, enabled: bool
) -> None:
    """Write *annotation.txt next to each plex's LC-MS files for local headless FragPipe."""
    if not enabled or not tmt_annotations:
        return
    runs_by_exp: dict[str, list[str]] = {}
    for row in manifest:
        exp = sanitize_experiment_name(row.experiment) or "Plex1"
        runs_by_exp.setdefault(exp, []).append(row.path)
    for rel, content in tmt_annotations.items():
        exp = rel.split("/", maxsplit=1)[0]
        if paths := runs_by_exp.get(exp):
            plex_dir = local_data.plex_directory(paths)
            local_data.write_plex_annotation(plex_dir, exp, content)


def build_execution_preview(
    req: JobSubmissionRequest, jobs_root: Path = DEFAULT_JOBS_ROOT, job_dir: Path | None = None
) -> ExecutionPlanPreview:
    """Validate local paths and show the inputs and commands before submission."""
    mode = _effective_mode(req.execution_mode)
    issues: list[ValidationIssue] = []
    _local_inputs(req, issues, host=mode == "local")
    str_params = normalize_gui_invariants(req.params)
    wf_text = _execution_workflow(str_params, req.workflow_preset)
    manifest_text = serialize_manifest_text(req.manifest)
    tmt_files: dict[str, str] = {}
    for annot in req.tmt_annotations:
        if annot.rows:
            tmt_files[f"{annot.experiment or 'exp1'}/annotation.txt"] = serialize_tmt_annotation(
                annot.rows
            )

    if job_dir is None:
        try:
            job_dir = _output_parent(req.output_folder, jobs_root) / "preview_job"
        except ValueError as exc:
            issues.append(
                ValidationIssue(severity="error", target="outputFolder", message=str(exc))
            )
            job_dir = jobs_root / "preview_job"
    headless, docker = _docker_command(job_dir, req, jobs_root)
    if mode == "local":
        headless = _local_command(job_dir, req, resolve_local_fragpipe() or "fragpipe")
    workdir = str(job_dir / "output") if mode == "local" else "/job/output"
    active_tools = detect_active_tools(str_params)
    dag_steps = build_pipeline_dag_preview(
        str_params, req.manifest, req.threads, req.ram_gb, workdir
    )
    issues.extend(validate_inputs(str_params, req.manifest, req.tmt_annotations))

    return ExecutionPlanPreview(
        workflow_text=wf_text,
        manifest_text=manifest_text,
        tmt_annotations=tmt_files,
        headless_cli=shlex.join(headless),
        docker_cli=shlex.join(docker),
        active_tools=active_tools,
        pipeline_steps=dag_steps,
        validation_issues=issues,
    )


def detect_runtime_info() -> dict[str, Any]:
    """Describe the worker configuration and supported tools for the Config tab."""
    docker_bin = shutil.which("docker")
    local_fp = resolve_local_fragpipe()
    return {
        "fragpipe_target_version": "25.0",
        "docker_exec_enabled": os.environ.get("FRAGPIPE_ENABLE_DOCKER_EXEC") == "1",
        "local_exec_enabled": local_fp is not None,
        "docker_cli_found": docker_bin is not None,
        "docker_bin_path": docker_bin or "not found in PATH",
        "docker_image": DEFAULT_DOCKER_IMAGE,
        "container_fragpipe_bin": DEFAULT_FRAGPIPE_BIN_IN_CONTAINER,
        "external_tools_mount": DEFAULT_TOOLS_FOLDER,
        "data_mount": str(local_data.HOST_DATA),
        "databases_mount": str(HOST_DB_WORKSPACE or fasta_manager.DEFAULT_DB_WORKSPACE),
        "jobs_mount": str(HOST_JOBS_ROOT or DEFAULT_JOBS_ROOT),
        "local_fragpipe_bin": local_fp,
        "engine_tiles": [
            {
                "name": "MSFragger",
                "key": "msfragger",
                "version": "4.5",
                "kind": "Java 17 (.jar)",
                "description": (
                    "Ultrafast closed, open, mass-offset, glyco, and DIA"
                    " database search (includes open-search artifact removal)."
                ),
                "url": "https://msfragger.nesvilab.org/",
            },
            {
                "name": "diaTracer",
                "key": "diatracer",
                "version": "3.1.5",
                "kind": "Rust Native Binary",
                "description": (
                    "5x-faster Rust DIA / diaPASEF 3D feature extraction & pseudo-MS/MS generation."
                ),
                "url": "https://diatracer.nesvilab.org/",
            },
            {
                "name": "FragCast",
                "key": "fragcast",
                "version": "0.11.1",
                "kind": "Rust CPU Deep Learning",
                "description": (
                    "CPU prediction & fine-tuning of RT, ion mobility"
                    " (1/K0), and MS2 spectra (no GPU or Python needed)."
                ),
                "url": "https://fragpipe.nesvilab.org/",
            },
            {
                "name": "IonQuant",
                "key": "ionquant",
                "version": "1.17.3",
                "kind": "Java 17 (.jar)",
                "description": (
                    "DDA MS1 label-free (MBR), SILAC/MS1-labeling,"
                    " and isobaric/hyperplexed quantification."
                ),
                "url": "https://ionquant.nesvilab.org/",
            },
            {
                "name": "FragDIA",
                "key": "fragdia",
                "version": "0.13.0",
                "kind": "Rust Native Binary",
                "description": (
                    "Default peptide-centric DIA search, two-pass"
                    " refinement, PTM localization & multiplexed DIA engine."
                ),
                "url": "https://fragpipe.nesvilab.org/",
            },
            {
                "name": "FragNovo",
                "key": "fragnovo",
                "version": "0.10.0",
                "kind": "Rust CPU De Novo + Models",
                "description": (
                    "CPU de novo peptide sequencing with 6 pretrained models and LoRA fine-tuning."
                ),
                "url": "https://fragpipe.nesvilab.org/",
            },
        ],
        "bundled_tools": [
            {
                "name": "MSFragger",
                "version": "4.5",
                "kind": "Java (.jar)",
                "license": "Bundled in FragPipe 25.0 (fragpipe.info)",
            },
            {
                "name": "FragDIA",
                "version": "0.13.0",
                "kind": "Rust Binary",
                "license": "Bundled in FragPipe 25.0",
            },
            {
                "name": "FragCast",
                "version": "0.11.1",
                "kind": "Rust Binary",
                "license": "Bundled in FragPipe 25.0 (CPU-native, no Python)",
            },
            {
                "name": "FragNovo + Models",
                "version": "0.10.0 / 2026-12",
                "kind": "Rust Binary",
                "license": "Bundled in FragPipe 25.0",
            },
            {
                "name": "IonQuant",
                "version": "1.17.3",
                "kind": "Java (.jar)",
                "license": "Bundled in FragPipe 25.0",
            },
            {
                "name": "diaTracer",
                "version": "3.1.5",
                "kind": "Rust Binary",
                "license": "Bundled in FragPipe 25.0",
            },
            {
                "name": "MSBooster",
                "version": "1.18.0",
                "kind": "Java (.jar)",
                "license": "Bundled (Apache 2.0)",
            },
            {
                "name": "Philosopher",
                "version": "5.2.0-RC6",
                "kind": "Go Binary",
                "license": "Bundled (GPLv3)",
            },
            {
                "name": "PTMProphet-rs",
                "version": "0.2.3",
                "kind": "Rust Binary",
                "license": "Bundled (40x faster PTM localization)",
            },
            {
                "name": "FragSpecLib",
                "version": "0.8.1",
                "kind": "Rust Binary",
                "license": "Bundled (26x faster Parquet library builder)",
            },
            {
                "name": "Percolator",
                "version": "3.7.1",
                "kind": "C++ Binary",
                "license": "Bundled (Apache 2.0)",
            },
            {
                "name": "TMT-Integrator",
                "version": "6.4.2",
                "kind": "Java (.jar)",
                "license": "Bundled (supports Hyperplexing)",
            },
            {
                "name": "PTM-Shepherd",
                "version": "3.2.1",
                "kind": "Java (.jar)",
                "license": "Bundled in FragPipe 25.0",
            },
            {
                "name": "GlycoShepherd & GlycoReporter",
                "version": "0.3.3 / 0.3.2",
                "kind": "Java (.jar)",
                "license": "Bundled in FragPipe 25.0",
            },
            {
                "name": "FPOP-Reporter & FragReporter",
                "version": "0.3.1 / 1.2.1",
                "kind": "Java (.jar)",
                "license": "Bundled in FragPipe 25.0",
            },
            {
                "name": "FragMeta & FragDbSplitter",
                "version": "1.1.4 / 1.0.12",
                "kind": "Rust / Java",
                "license": "Bundled in FragPipe 25.0",
            },
            {
                "name": "FragViz",
                "version": "0.6.10",
                "kind": "Rust Binary",
                "license": "Bundled (writes fragpipe-report.pdf)",
            },
            {
                "name": "DIA-NN (Optional External)",
                "version": "1.8.2 - 2.7",
                "kind": "C++ Binary",
                "license": "Optional mount via diann.executable-path",
            },
        ],
    }


class JobManager:
    """Manages async execution, live SSE console subscribers, and local job results."""

    def __init__(self, jobs_root: Path = DEFAULT_JOBS_ROOT) -> None:
        """Create the jobs directory and initialize the in-memory queue."""
        self.jobs_root = jobs_root
        self.jobs_root.mkdir(parents=True, exist_ok=True)
        self._jobs: dict[str, JobStatusRecord] = {}
        self._tasks: dict[str, asyncio.Task[None]] = {}
        self._subscribers: dict[str, list[asyncio.Queue[str | None]]] = {}
        self._procs: dict[str, asyncio.subprocess.Process] = {}

    def list_jobs(self) -> list[JobStatusRecord]:
        """List jobs from this server session, most recent first."""
        return sorted(self._jobs.values(), key=lambda j: j.created_at, reverse=True)

    def get_job(self, job_id: str) -> JobStatusRecord | None:
        """Look up the current state of a job."""
        return self._jobs.get(job_id)

    def _emit_log(self, job_id: str, line: str) -> None:
        job = self._jobs[job_id]
        job.log_lines.append(line)
        for q in self._subscribers.get(job_id, []):
            q.put_nowait(line)

    def _close_subscribers(self, job_id: str) -> None:
        for q in self._subscribers.pop(job_id, []):
            q.put_nowait(None)

    def subscribe(self, job_id: str) -> asyncio.Queue[str | None]:
        """Replay existing log lines and queue new ones until a terminal event."""
        q: asyncio.Queue[str | None] = asyncio.Queue()
        job = self._jobs[job_id]
        for existing in job.log_lines:
            q.put_nowait(existing)
        if job.status in ("COMPLETED", "FAILED", "CANCELLED"):
            q.put_nowait(None)
            return q
        self._subscribers.setdefault(job_id, []).append(q)
        return q

    def unsubscribe(self, job_id: str, q: asyncio.Queue[str | None]) -> None:
        """Stop forwarding log lines to a disconnected client."""
        subs = self._subscribers.get(job_id, [])
        if q in subs:
            subs.remove(q)

    def _check_mode_enabled(self, mode: str) -> str | None:
        if mode == "docker" and os.environ.get("FRAGPIPE_ENABLE_DOCKER_EXEC") != "1":
            message = "Docker execution is disabled. Enable the worker or select simulation."
            raise ValueError(message)
        if mode == "local":
            executable = resolve_local_fragpipe()
            if not executable:
                message = (
                    "Local FragPipe executable not found."
                    " Set FRAGPIPE_LOCAL_BIN in .env or select simulation."
                )
                raise ValueError(message)
            return executable
        return None

    async def submit_job(self, req: JobSubmissionRequest) -> JobStatusRecord:
        """Validate inputs and schedule a new or resumed job."""
        mode = _effective_mode(req.execution_mode)
        local_bin = self._check_mode_enabled(mode)
        if req.resume:
            previous = self._jobs.get(req.resume_job_id or "")
            if (
                not previous
                or previous.status not in {"FAILED", "CANCELLED"}
                or previous.execution_mode != mode
            ):
                message = "Choose a failed or cancelled job in the same execution mode to resume."
                raise ValueError(message)
            job_id = previous.job_id
            relative = Path(previous.job_dir).relative_to(self.jobs_root).as_posix()
            job_dir = _output_parent(str(local_data.WORK_BROWSER_ROOT / relative), self.jobs_root)
        else:
            job_id = datetime.now(UTC).strftime("%Y%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:6]
            job_dir = _output_parent(req.output_folder, self.jobs_root) / job_id
        plan = build_execution_preview(req, self.jobs_root, job_dir)
        errors = [issue.message for issue in plan.validation_issues if issue.severity == "error"]
        if errors:
            raise ValueError(" ".join(errors))
        _stage_local_tmt_annotations(
            req.manifest, plan.tmt_annotations, enabled=bool(local_bin) and not req.resume
        )

        if not req.resume:
            job_dir.mkdir()
        out_dir = job_dir / "output"
        out_dir.mkdir(exist_ok=True)
        str_params = normalize_gui_invariants(req.params)
        inputs = {
            job_dir / "fragpipe.workflow": plan.workflow_text,
            job_dir / "fragpipe-files.fp-manifest": plan.manifest_text,
            **{out_dir / rel: content for rel, content in plan.tmt_annotations.items()},
        }
        if req.resume and set(out_dir.glob("*/annotation.txt")) != {
            out_dir / rel for rel in plan.tmt_annotations
        }:
            message = "Resume requires the original TMT annotations."
            raise ValueError(message)
        for path, content in inputs.items():
            if req.resume:
                if not path.is_file() or path.read_text(encoding="utf-8") != content:
                    message = "Resume requires the original workflow, manifest and TMT annotations."
                    raise ValueError(message)
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content, encoding="utf-8")
        headless, docker = _docker_command(job_dir, req, self.jobs_root)
        if local_bin:
            headless = _local_command(job_dir, req, local_bin)

        record = JobStatusRecord(
            job_id=job_id,
            job_name=req.job_name,
            workflow_preset=req.workflow_preset,
            status="QUEUED",
            execution_mode=mode,
            dry_run=req.dry_run,
            resume=req.resume,
            threads=req.threads,
            ram_gb=req.ram_gb,
            created_at=datetime.now(UTC).isoformat(),
            job_dir=str(job_dir),
            docker_cli=shlex.join(docker),
            headless_cli=shlex.join(headless),
            active_tools=detect_active_tools(str_params),
        )
        self._jobs[job_id] = record

        task = asyncio.create_task(self._run_job(job_id, req, str_params, job_dir, out_dir))
        self._tasks[job_id] = task
        return record

    async def cancel_job(self, job_id: str) -> JobStatusRecord | None:
        """Terminate an active worker and wait for the job to stop."""
        job = self._jobs.get(job_id)
        if not job or job.status not in {"RUNNING", "QUEUED"}:
            return job
        proc = self._procs.get(job_id)
        if proc and proc.returncode is None:
            proc.terminate()
        task = self._tasks[job_id]
        self._emit_log(job_id, "[FRAGPIPE-WEB] Job cancelled by user.")
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        job.status = "CANCELLED"
        job.finished_at = datetime.now(UTC).isoformat()
        self._close_subscribers(job_id)
        return job

    def _collect_outputs(self, job_dir: Path) -> list[JobOutputFile]:
        files: list[JobOutputFile] = []
        for p in sorted(job_dir.rglob("*")):
            if p.is_file() and p.resolve().is_relative_to(job_dir.resolve()):
                files.append(
                    JobOutputFile(
                        name=p.name,
                        relative_path=str(p.relative_to(job_dir)),
                        size_bytes=p.stat().st_size,
                    )
                )
        return files

    async def _run_job(
        self,
        job_id: str,
        req: JobSubmissionRequest,
        str_params: dict[str, str],
        job_dir: Path,
        out_dir: Path,
    ) -> None:
        job = self._jobs[job_id]
        job.status = "RUNNING"
        try:
            if job.execution_mode == "docker":
                await self._execute_docker(job_id, req, job_dir)
            elif job.execution_mode == "local":
                await self._execute_local(job_id, req, job_dir)
            else:
                await self._execute_simulation(job_id, req, str_params, job_dir, out_dir)

            (out_dir / "log_fragpipe.txt").write_text(
                "\n".join(job.log_lines) + "\n", encoding="utf-8"
            )
            job.status = "COMPLETED"
            job.finished_at = datetime.now(UTC).isoformat()

        except asyncio.CancelledError:
            job.status = "CANCELLED"
            job.finished_at = datetime.now(UTC).isoformat()
        except Exception as exc:
            job.status = "FAILED"
            job.finished_at = datetime.now(UTC).isoformat()
            self._emit_log(job_id, f"[ERROR] Execution failed: {exc}")
        finally:
            self._procs.pop(job_id, None)
            job.output_files = self._collect_outputs(job_dir)
            self._close_subscribers(job_id)

    async def _execute_docker(self, job_id: str, req: JobSubmissionRequest, job_dir: Path) -> None:
        _, cmd = _docker_command(job_dir, req, self.jobs_root)
        await self._stream_subprocess(
            job_id,
            cmd,
            header=f"[DOCKER] Launching container {DEFAULT_DOCKER_IMAGE}...",
            label="FragPipe Docker container",
        )

    async def _execute_local(self, job_id: str, req: JobSubmissionRequest, job_dir: Path) -> None:
        executable = resolve_local_fragpipe()
        if not executable:
            message = "Local FragPipe executable became unavailable."
            raise RuntimeError(message)
        cmd = _local_command(job_dir, req, executable)
        env = _local_java_env(executable)
        if env is not None:
            self._emit_log(job_id, f"[LOCAL] Using bundled Java runtime: {env['JAVA_HOME']}")
        await self._stream_subprocess(
            job_id,
            cmd,
            header=f"[LOCAL] Launching FragPipe executable {executable}...",
            label="Local FragPipe process",
            env=env,
        )

    async def _stream_subprocess(
        self,
        job_id: str,
        cmd: list[str],
        *,
        header: str,
        label: str,
        env: dict[str, str] | None = None,
    ) -> None:
        self._emit_log(job_id, header)
        self._emit_log(job_id, "  $ " + " ".join(shlex.quote(c) for c in cmd))

        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
            env=env,
        )
        self._procs[job_id] = proc
        if proc.stdout is None:
            message = "Cannot stream process logs without stdout."
            raise RuntimeError(message)
        while True:
            raw_line = await proc.stdout.readline()
            if not raw_line:
                break
            self._emit_log(job_id, raw_line.decode("utf-8", errors="replace").rstrip("\r\n"))

        rc = await proc.wait()
        if rc != 0:
            message = f"{label} exited with non-zero code {rc}"
            raise RuntimeError(message)

    async def _execute_simulation(
        self,
        job_id: str,
        req: JobSubmissionRequest,
        str_params: dict[str, str],
        job_dir: Path,
        out_dir: Path,
    ) -> None:
        steps = build_pipeline_dag_preview(
            str_params, req.manifest, req.threads, req.ram_gb, "/job/output"
        )
        self._emit_log(job_id, "FragPipe v25.0 (Headless Container Engine — Simulation Mode)")
        self._emit_log(
            job_id, "System OS: Linux 6.8 (Ubuntu 24.04 Container, glibc 2.39), Architecture: amd64"
        )
        self._emit_log(
            job_id,
            f"Java Info: OpenJDK 17.0.21, Max Memory: {req.ram_gb} GB, Threads: {req.threads}",
        )
        self._emit_log(
            job_id,
            f"Loaded workflow: {job_dir / 'fragpipe.workflow'} (preset: {req.workflow_preset})",
        )
        self._emit_log(
            job_id,
            (
                f"Loaded manifest: {job_dir / 'fragpipe-files.fp-manifest'} ({len(req.manifest)} "
                "LC-MS runs)"
            ),
        )
        if req.resume:
            self._emit_log(
                job_id,
                "Resume mode (--resume) enabled: completed steps in workdir will be skipped.",
            )
        self._emit_log(job_id, f"{len(steps)} commands to execute:")
        for s in steps:
            self._emit_log(job_id, f"  [{s.step_number}] {s.tool}: {s.command_preview}")
        self._emit_log(job_id, "~~~~~~~~~~~~~~~~~~~~~~")

        if req.dry_run:
            await asyncio.sleep(0.15)
            self._emit_log(job_id, "It's a dry-run, not running the commands.")
            return

        for s in steps:
            await asyncio.sleep(0.18)
            ts = datetime.now(UTC).strftime("%Y-%m-%d %H:%M:%S")
            self._emit_log(job_id, f"{ts} [INFO] - Executing {s.tool} ({s.summary})")
            self._emit_log(job_id, "  Workdir: /job/output")
            self._emit_log(job_id, f"  Cmd: {s.command_preview}")
            await asyncio.sleep(0.14)
            self._emit_log(job_id, f"Process '{s.tool}' finished, exit code: 0")

        exps = sorted({r.experiment or "exp1" for r in req.manifest}) or ["exp1"]
        int_headers = "\t".join(f"{e} Intensity" for e in exps)
        maxlfq_headers = "\t".join(f"{e} MaxLFQ Intensity" for e in exps)
        sample_vals_1 = "\t".join(str(4820000 + i * 310000) for i in range(len(exps)))
        sample_vals_2 = "\t".join(str(1950000 + i * 145000) for i in range(len(exps)))

        (out_dir / "combined_protein.tsv").write_text(
            "Protein\tProtein ID\tEntry Name\tGene\tLength\tOrganism"
            f"\tCombined Total Peptides\t{int_headers}\t{maxlfq_headers}\n"
            "sp|P02768|ALBU_HUMAN\tP02768\tALBU_HUMAN\tALB\t609"
            f"\tHomo sapiens\t48\t{sample_vals_1}\t{sample_vals_1}\n"
            "sp|P04406|G3P_HUMAN\tP04406\tG3P_HUMAN\tGAPDH\t335"
            f"\tHomo sapiens\t24\t{sample_vals_2}\t{sample_vals_2}\n",
            encoding="utf-8",
        )
        (out_dir / "combined_peptide.tsv").write_text(
            "Peptide Sequence\tPrev AA\tNext AA\tStart\tEnd\tPeptide"
            f" Length\tCharges\tProtein\tGene\t{int_headers}\n"
            f"LVNEVTEFAK\tK\tT\t66\t75\t10\t2\tsp|P02768|ALBU_HUMAN\tALB\t{sample_vals_1}\n"
            f"GALQNIIPASTGAAK\tR\tA\t201\t215\t15\t2,3\tsp|P04406|G3P_HUMAN\tGAPDH\t{sample_vals_2}\n",
            encoding="utf-8",
        )
        (out_dir / "psm.tsv").write_text(
            "Spectrum\tPeptide\tModified Peptide\tCharge\tRetention"
            "\tObserved Mass\tProbability\tExpectation\tProtein\tGene\n"
            "run1.04120.04120.2\tLVNEVTEFAK\tLVNEVTEFAK\t2\t1842.4\t1149.615\t0.9998\t1.2e-09\tsp|P02768|ALBU_HUMAN\tALB\n"
            "run1.08914.08914.2\tGALQNIIPASTGAAK\tGALQNIIPASTGAAK\t2\t2615.9\t1411.792\t0.9994\t4.8e-08\tsp|P04406|G3P_HUMAN\tGAPDH\n",
            encoding="utf-8",
        )

        if str_params.get("dia.run-dia-quant") == "true":
            dia_dir = out_dir / "dia-quant-output"
            dia_dir.mkdir(exist_ok=True)
            if str_params.get("diann.run-diann") == "true":
                (dia_dir / "report.pg_matrix.tsv").write_text(
                    "Protein.Group\tProtein.Ids\tProtein.Names\tGenes\t"
                    + "\t".join(r.path for r in req.manifest)
                    + "\n"
                    "P02768\tP02768\tALBU_HUMAN\tALB\t"
                    + "\t".join("5120400" for _ in req.manifest)
                    + "\n",
                    encoding="utf-8",
                )
            else:
                (dia_dir / "fragdia_protein.tsv").write_text(
                    f"Protein\tGene\tGlobal PG Q-value\t{int_headers}\n"
                    f"sp|P02768|ALBU_HUMAN\tALB\t0.0001\t{sample_vals_1}\n"
                    f"sp|P04406|G3P_HUMAN\tGAPDH\t0.0002\t{sample_vals_2}\n",
                    encoding="utf-8",
                )

        if str_params.get("tmtintegrator.run-tmtintegrator") == "true":
            tmt_dir = out_dir / "tmt-report"
            tmt_dir.mkdir(exist_ok=True)
            (tmt_dir / "abundance_gene_MD.tsv").write_text(
                "Index\tNumberPSM\tProteinID\tMaxPepProb\tReferenceIntensity\tSample_1\tSample_2\n"
                "ALB\t64\tP02768\t0.9999\t21.42\t21.38\t21.55\n"
                "GAPDH\t31\tP04406\t0.9995\t19.84\t19.79\t20.11\n",
                encoding="utf-8",
            )

        if str_params.get("fragnovo.run-fragnovo") == "true":
            fn_dir = out_dir / "fragnovo"
            fn_dir.mkdir(exist_ok=True)
            (fn_dir / "denovo_candidates.tsv").write_text(
                "Spectrum\tRank\tPredicted Peptide\tFragNovo Score\tDB vs FragNovo\n"
                "run1.04120.04120.2\t1\tLVNEVTEFAK\t0.994\tagree\n"
                "run1.10412.10412.2\t1\tVYLAENQPEK\t0.941\tdenovo_only\n",
                encoding="utf-8",
            )

        self._emit_log(
            job_id,
            (
                "=============================================================ALL JOBS DONE IN "
                "0.1 MINUTES============================================================="
            ),
        )


JOB_MANAGER = JobManager()
