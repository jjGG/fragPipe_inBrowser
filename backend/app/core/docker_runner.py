"""FragPipe Headless Docker & Async Job Execution Engine.

Writes authentic FragPipe v24.0 job bundles:
  - fragpipe.workflow
  - fragpipe-files.fp-manifest
  - <experiment>/annotation.txt (for TMT / iTRAQ workflows)

Executes via:
  - 'docker': Official / FGCZ FragPipe headless Linux container (`fragpipe --headless ...`)
  - 'local': Local `fragpipe` binary if FRAGPIPE_BIN is configured
  - 'simulate': High-fidelity DAG simulator (writes real .workflow & .fp-manifest files,
    streams authentic FragPipe console logs over SSE, generates representative TSV outputs,
    and triggers B-Fabric Workunit/Resource staging)
"""

from __future__ import annotations

import asyncio
import os
import shlex
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

from .bfabric_bridge import BFABRIC_BRIDGE, BfabricWorkunitRecord
from .fasta_manager import DEFAULT_DB_WORKSPACE
from .manifest import (
    ExecutionPlanPreview,
    ManifestRow,
    TmtExperimentAnnotation,
    build_pipeline_dag_preview,
    serialize_manifest_text,
    serialize_tmt_annotation,
    validate_inputs,
)
from .workflows import detect_active_tools, normalize_gui_invariants, serialize_workflow_text

DEFAULT_JOBS_ROOT = Path(
    os.environ.get(
        "FRAGPIPE_JOBS_DIR",
        str(Path(__file__).resolve().parent.parent.parent / "jobs_workspace"),
    )
)
DEFAULT_DOCKER_IMAGE = os.environ.get("FRAGPIPE_DOCKER_IMAGE", "fgcz/fragpipe-headless:24.0")
DEFAULT_FRAGPIPE_BIN_IN_CONTAINER = os.environ.get(
    "FRAGPIPE_CONTAINER_BIN",
    "/fragpipe_bin/current/bin/fragpipe",
)
DEFAULT_TOOLS_FOLDER = os.environ.get("FRAGPIPE_TOOLS_FOLDER", "/opt/fragpipe_tools")
DEFAULT_DATA_MOUNT = os.environ.get("FRAGPIPE_DATA_MOUNT", "/data")
DEFAULT_DB_MOUNT = os.environ.get("FRAGPIPE_DB_MOUNT", "/databases")


class JobSubmissionRequest(BaseModel):
    job_name: str = Field("FragPipe_Analysis", alias="jobName")
    workflow_preset: str = Field("LFQ-MBR", alias="workflowPreset")
    params: dict[str, Any]
    manifest: list[ManifestRow]
    tmt_annotations: list[TmtExperimentAnnotation] = Field(default_factory=list, alias="tmtAnnotations")
    threads: int = 16
    ram_gb: int = Field(32, alias="ramGb")
    dry_run: bool = Field(False, alias="dryRun")
    execution_mode: str = Field("auto", alias="executionMode")  # "auto" | "docker" | "simulate"
    auto_stage_bfabric: bool = Field(True, alias="autoStageBfabric")
    container_id: int = Field(32410, alias="containerId")
    bfabric_token: str | None = Field(None, alias="bfabricToken")

    model_config = {"populate_by_name": True}


class JobOutputFile(BaseModel):
    name: str
    relative_path: str
    size_bytes: int


class JobStatusRecord(BaseModel):
    job_id: str
    job_name: str
    workflow_preset: str
    status: str  # "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED"
    execution_mode: str
    dry_run: bool
    container_id: int
    threads: int
    ram_gb: int
    created_at: str
    finished_at: str | None = None
    job_dir: str
    docker_cli: str
    headless_cli: str
    active_tools: list[str]
    log_lines: list[str] = Field(default_factory=list)
    output_files: list[JobOutputFile] = Field(default_factory=list)
    bfabric_workunit: BfabricWorkunitRecord | None = None


def build_cli_commands(
    job_dir: Path,
    threads: int,
    ram_gb: int,
    dry_run: bool,
    docker_image: str = DEFAULT_DOCKER_IMAGE,
) -> tuple[str, str]:
    """Construct both the bare `fragpipe --headless` CLI and the `docker run` wrapper."""
    headless_parts = [
        DEFAULT_FRAGPIPE_BIN_IN_CONTAINER,
        "--headless",
        "--workflow",
        "/job/fragpipe.workflow",
        "--manifest",
        "/job/fragpipe-files.fp-manifest",
        "--workdir",
        "/job/output",
        "--threads",
        str(threads),
        "--ram",
        str(ram_gb),
        "--config-tools-folder",
        DEFAULT_TOOLS_FOLDER,
    ]
    if dry_run:
        headless_parts.append("--dry-run")
    headless_cli = " ".join(shlex.quote(p) for p in headless_parts)

    docker_parts = [
        "docker",
        "run",
        "--rm",
        "--platform",
        "linux/amd64",
        "-v",
        f"{job_dir}:/job",
        "-v",
        f"{DEFAULT_DATA_MOUNT}:/data:ro",
        "-v",
        f"{DEFAULT_DB_MOUNT}:/databases:ro",
        "-v",
        f"{DEFAULT_DB_WORKSPACE}:{DEFAULT_DB_WORKSPACE}:ro",
        "-v",
        f"{DEFAULT_TOOLS_FOLDER}:{DEFAULT_TOOLS_FOLDER}:ro",
        docker_image,
        *headless_parts,
    ]
    docker_cli = " \\\n  ".join(
        [
            "docker run --rm --platform linux/amd64",
            f"-v {shlex.quote(str(job_dir))}:/job",
            f"-v {shlex.quote(DEFAULT_DATA_MOUNT)}:/data:ro",
            f"-v {shlex.quote(DEFAULT_DB_MOUNT)}:/databases:ro",
            f"-v {shlex.quote(str(DEFAULT_DB_WORKSPACE))}:{shlex.quote(str(DEFAULT_DB_WORKSPACE))}:ro",
            f"-v {shlex.quote(DEFAULT_TOOLS_FOLDER)}:{shlex.quote(DEFAULT_TOOLS_FOLDER)}:ro",
            shlex.quote(docker_image),
            headless_cli,
        ]
    )
    return headless_cli, docker_cli


def build_execution_preview(req: JobSubmissionRequest) -> ExecutionPlanPreview:
    str_params = normalize_gui_invariants(req.params)
    wf_text = serialize_workflow_text(str_params, workflow_name=req.workflow_preset)
    manifest_text = serialize_manifest_text(req.manifest)
    tmt_files: dict[str, str] = {}
    for annot in req.tmt_annotations:
        if annot.rows:
            tmt_files[f"{annot.experiment}/annotation.txt"] = serialize_tmt_annotation(annot.rows)

    preview_dir = DEFAULT_JOBS_ROOT / "preview_job"
    headless_cli, docker_cli = build_cli_commands(
        preview_dir, req.threads, req.ram_gb, req.dry_run
    )
    active_tools = detect_active_tools(str_params)
    dag_steps = build_pipeline_dag_preview(
        str_params, req.manifest, req.threads, req.ram_gb, "/job/output"
    )
    issues = validate_inputs(str_params, req.manifest, req.tmt_annotations)

    return ExecutionPlanPreview(
        workflow_text=wf_text,
        manifest_text=manifest_text,
        tmt_annotations=tmt_files,
        headless_cli=headless_cli,
        docker_cli=docker_cli,
        active_tools=active_tools,
        pipeline_steps=dag_steps,
        validation_issues=issues,
    )


def detect_runtime_info() -> dict[str, Any]:
    """Inspect host Docker / FragPipe capabilities for the Config tab."""
    docker_bin = shutil.which("docker")
    local_fp = os.environ.get("FRAGPIPE_LOCAL_BIN") or shutil.which("fragpipe")
    return {
        "fragpipe_target_version": "24.0",
        "docker_cli_found": docker_bin is not None,
        "docker_bin_path": docker_bin or "not found in PATH",
        "docker_image": DEFAULT_DOCKER_IMAGE,
        "container_fragpipe_bin": DEFAULT_FRAGPIPE_BIN_IN_CONTAINER,
        "external_tools_mount": DEFAULT_TOOLS_FOLDER,
        "data_mount": DEFAULT_DATA_MOUNT,
        "databases_mount": DEFAULT_DB_MOUNT,
        "local_fragpipe_bin": local_fp,
        "bfabric_mode": BFABRIC_BRIDGE.mode,
        "bfabric_url": BFABRIC_BRIDGE.bfabric_url,
        "bundled_tools": [
            {"name": "MSFragger", "version": "4.2", "kind": "Java (.jar)", "license": "Academic/Commercial mount (/opt/fragpipe_tools)"},
            {"name": "IonQuant", "version": "1.11.9", "kind": "Java (.jar)", "license": "Academic/Commercial mount (/opt/fragpipe_tools)"},
            {"name": "diaTracer", "version": "1.2.2", "kind": "Java (.jar)", "license": "Academic/Commercial mount (/opt/fragpipe_tools)"},
            {"name": "MSBooster", "version": "1.4.14", "kind": "Java (.jar)", "license": "Bundled in FragPipe"},
            {"name": "Philosopher", "version": "5.1.1", "kind": "Go Binary", "license": "Bundled (GPLv3)"},
            {"name": "Percolator", "version": "3.7.1", "kind": "C++ Binary", "license": "Bundled (Apache 2.0)"},
            {"name": "PTM-Shepherd", "version": "3.0.11", "kind": "Java (.jar)", "license": "Bundled in FragPipe"},
            {"name": "TMT-Integrator", "version": "6.1.3", "kind": "Java (.jar)", "license": "Bundled in FragPipe"},
            {"name": "Crystal-C", "version": "1.5.10", "kind": "Java (.jar)", "license": "Bundled in FragPipe"},
            {"name": "DIA-Umpire SE", "version": "2.3.3", "kind": "Java (.jar)", "license": "Bundled in FragPipe"},
            {"name": "EasyPQP / SpecLib", "version": "0.1.50", "kind": "Python 3.11", "license": "Bundled in Docker image"},
            {"name": "DIA-NN", "version": "2.0", "kind": "C++ Binary", "license": "Mounted / Configured via --config-diann"},
        ],
    }


class JobManager:
    """Manages async execution, live SSE console subscribers, and B-Fabric result staging."""

    def __init__(self, jobs_root: Path = DEFAULT_JOBS_ROOT) -> None:
        self.jobs_root = jobs_root
        self.jobs_root.mkdir(parents=True, exist_ok=True)
        self._jobs: dict[str, JobStatusRecord] = {}
        self._tasks: dict[str, asyncio.Task[None]] = {}
        self._subscribers: dict[str, list[asyncio.Queue[str | None]]] = {}
        self._procs: dict[str, asyncio.subprocess.Process] = {}

    def list_jobs(self) -> list[JobStatusRecord]:
        return sorted(self._jobs.values(), key=lambda j: j.created_at, reverse=True)

    def get_job(self, job_id: str) -> JobStatusRecord | None:
        return self._jobs.get(job_id)

    def _emit_log(self, job_id: str, line: str) -> None:
        job = self._jobs.get(job_id)
        if not job:
            return
        job.log_lines.append(line)
        for q in self._subscribers.get(job_id, []):
            q.put_nowait(line)

    def _close_subscribers(self, job_id: str) -> None:
        for q in self._subscribers.get(job_id, []):
            q.put_nowait(None)

    def subscribe(self, job_id: str) -> asyncio.Queue[str | None]:
        q: asyncio.Queue[str | None] = asyncio.Queue()
        job = self._jobs.get(job_id)
        if job:
            for existing in job.log_lines:
                q.put_nowait(existing)
            if job.status in ("COMPLETED", "FAILED", "CANCELLED"):
                q.put_nowait(None)
                return q
        self._subscribers.setdefault(job_id, []).append(q)
        return q

    def unsubscribe(self, job_id: str, q: asyncio.Queue[str | None]) -> None:
        subs = self._subscribers.get(job_id, [])
        if q in subs:
            subs.remove(q)

    async def submit_job(self, req: JobSubmissionRequest) -> JobStatusRecord:
        job_id = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:6]
        job_dir = self.jobs_root / job_id
        out_dir = job_dir / "output"
        out_dir.mkdir(parents=True, exist_ok=True)

        str_params = normalize_gui_invariants(req.params)

        # Write authentic FragPipe .workflow, .fp-manifest, and optional TMT annotation.txt
        wf_path = job_dir / "fragpipe.workflow"
        manifest_path = job_dir / "fragpipe-files.fp-manifest"
        wf_path.write_text(
            serialize_workflow_text(str_params, workflow_name=req.workflow_preset),
            encoding="utf-8",
        )
        manifest_path.write_text(serialize_manifest_text(req.manifest), encoding="utf-8")

        for annot in req.tmt_annotations:
            if annot.rows:
                exp_dir = out_dir / (annot.experiment or "exp1")
                exp_dir.mkdir(parents=True, exist_ok=True)
                (exp_dir / "annotation.txt").write_text(
                    serialize_tmt_annotation(annot.rows), encoding="utf-8"
                )

        headless_cli, docker_cli = build_cli_commands(
            job_dir, req.threads, req.ram_gb, req.dry_run
        )

        mode = req.execution_mode
        if mode == "auto":
            # Use simulation unless FRAGPIPE_ENABLE_DOCKER_EXEC=1 is explicitly enabled on compute host
            mode = "docker" if os.environ.get("FRAGPIPE_ENABLE_DOCKER_EXEC") == "1" else "simulate"

        record = JobStatusRecord(
            job_id=job_id,
            job_name=req.job_name,
            workflow_preset=req.workflow_preset,
            status="QUEUED",
            execution_mode=mode,
            dry_run=req.dry_run,
            container_id=req.container_id,
            threads=req.threads,
            ram_gb=req.ram_gb,
            created_at=datetime.now(timezone.utc).isoformat(),
            job_dir=str(job_dir),
            docker_cli=docker_cli,
            headless_cli=headless_cli,
            active_tools=detect_active_tools(str_params),
        )
        self._jobs[job_id] = record

        task = asyncio.create_task(self._run_job(job_id, req, str_params, job_dir, out_dir))
        self._tasks[job_id] = task
        return record

    async def cancel_job(self, job_id: str) -> JobStatusRecord | None:
        job = self._jobs.get(job_id)
        if not job:
            return None
        proc = self._procs.get(job_id)
        if proc and proc.returncode is None:
            proc.terminate()
        task = self._tasks.get(job_id)
        if task and not task.done():
            task.cancel()
        job.status = "CANCELLED"
        job.finished_at = datetime.now(timezone.utc).isoformat()
        self._emit_log(job_id, "[FRAGPIPE-WEB] Job cancelled by user.")
        self._close_subscribers(job_id)
        return job

    def _collect_outputs(self, job_dir: Path) -> list[JobOutputFile]:
        files: list[JobOutputFile] = []
        for p in sorted(job_dir.rglob("*")):
            if p.is_file():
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
            else:
                await self._execute_simulation(job_id, req, str_params, job_dir, out_dir)

            # Persist full console log into output/log_fragpipe.txt just like TabRun.saveLogToFile
            (out_dir / "log_fragpipe.txt").write_text(
                "\n".join(job.log_lines) + "\n", encoding="utf-8"
            )
            job.output_files = self._collect_outputs(job_dir)
            job.status = "COMPLETED"
            job.finished_at = datetime.now(timezone.utc).isoformat()

            if req.auto_stage_bfabric and not req.dry_run:
                self._emit_log(
                    job_id,
                    f"[B-FABRIC] Staging outputs to B-Fabric Container p{req.container_id}...",
                )
                wu = BFABRIC_BRIDGE.stage_job_outputs(
                    job_id=job_id,
                    job_dir=job_dir,
                    container_id=req.container_id,
                    workflow_preset=req.workflow_preset,
                    workunit_name=f"{req.job_name}_{req.workflow_preset}",
                    token=req.bfabric_token,
                )
                job.bfabric_workunit = wu
                job.output_files = self._collect_outputs(job_dir)
                self._emit_log(
                    job_id,
                    f"[B-FABRIC] Registered Workunit #{wu.workunit_id} ({len(wu.resources)} MD5-verified resources) -> {wu.bfabric_link}",
                )
        except asyncio.CancelledError:
            job.status = "CANCELLED"
            job.finished_at = datetime.now(timezone.utc).isoformat()
        except Exception as exc:
            job.status = "FAILED"
            job.finished_at = datetime.now(timezone.utc).isoformat()
            self._emit_log(job_id, f"[ERROR] Execution failed: {exc}")
        finally:
            self._close_subscribers(job_id)

    async def _execute_docker(
        self, job_id: str, req: JobSubmissionRequest, job_dir: Path
    ) -> None:
        cmd = [
            "docker",
            "run",
            "--rm",
            "--platform",
            "linux/amd64",
            "-v",
            f"{job_dir}:/job",
            "-v",
            f"{DEFAULT_DATA_MOUNT}:/data:ro",
            "-v",
            f"{DEFAULT_DB_MOUNT}:/databases:ro",
            "-v",
            f"{DEFAULT_DB_WORKSPACE}:{DEFAULT_DB_WORKSPACE}:ro",
            "-v",
            f"{DEFAULT_TOOLS_FOLDER}:{DEFAULT_TOOLS_FOLDER}:ro",
            DEFAULT_DOCKER_IMAGE,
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
            "--config-tools-folder",
            DEFAULT_TOOLS_FOLDER,
        ]
        if req.dry_run:
            cmd.append("--dry-run")

        self._emit_log(job_id, f"[DOCKER] Launching container {DEFAULT_DOCKER_IMAGE}...")
        self._emit_log(job_id, "  $ " + " ".join(shlex.quote(c) for c in cmd))

        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        self._procs[job_id] = proc
        assert proc.stdout is not None
        while True:
            raw_line = await proc.stdout.readline()
            if not raw_line:
                break
            self._emit_log(job_id, raw_line.decode("utf-8", errors="replace").rstrip("\r\n"))

        rc = await proc.wait()
        if rc != 0:
            raise RuntimeError(f"FragPipe Docker container exited with non-zero code {rc}")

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
        self._emit_log(job_id, "FragPipe v24.0 (Headless Container Engine — Simulation Mode)")
        self._emit_log(job_id, "System OS: Linux 6.8 (Ubuntu 24.04 Container), Architecture: amd64")
        self._emit_log(job_id, f"Java Info: OpenJDK 17.0.13, Max Memory: {req.ram_gb} GB, Threads: {req.threads}")
        self._emit_log(job_id, f"Loaded workflow: {job_dir / 'fragpipe.workflow'} (preset: {req.workflow_preset})")
        self._emit_log(job_id, f"Loaded manifest: {job_dir / 'fragpipe-files.fp-manifest'} ({len(req.manifest)} LC-MS runs)")
        self._emit_log(job_id, f"{len(steps)} commands to execute:")
        for s in steps:
            self._emit_log(job_id, f"  [{s.step_number}] {s.tool}: {s.commandPreview}")
        self._emit_log(job_id, "~~~~~~~~~~~~~~~~~~~~~~")

        if req.dry_run:
            await asyncio.sleep(0.15)
            self._emit_log(job_id, "It's a dry-run, not running the commands.")
            return

        for s in steps:
            await asyncio.sleep(0.22)
            ts = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
            self._emit_log(job_id, f"{ts} [INFO] - Executing {s.tool} ({s.summary})")
            self._emit_log(job_id, f"  Workdir: /job/output")
            self._emit_log(job_id, f"  Cmd: {s.commandPreview}")
            await asyncio.sleep(0.18)
            self._emit_log(job_id, f"Process '{s.tool}' finished, exit code: 0")

        # Write representative FragPipe TSV result tables for downstream inspection & B-Fabric staging
        exps = sorted({r.experiment or "exp1" for r in req.manifest}) or ["exp1"]
        int_headers = "\t".join(f"{e} Intensity" for e in exps)
        maxlfq_headers = "\t".join(f"{e} MaxLFQ Intensity" for e in exps)
        sample_vals_1 = "\t".join(str(4820000 + i * 310000) for i in range(len(exps)))
        sample_vals_2 = "\t".join(str(1950000 + i * 145000) for i in range(len(exps)))

        (out_dir / "combined_protein.tsv").write_text(
            f"Protein\tProtein ID\tEntry Name\tGene\tLength\tOrganism\tCombined Total Peptides\t{int_headers}\t{maxlfq_headers}\n"
            f"sp|P02768|ALBU_HUMAN\tP02768\tALBU_HUMAN\tALB\t609\tHomo sapiens\t48\t{sample_vals_1}\t{sample_vals_1}\n"
            f"sp|P04406|G3P_HUMAN\tP04406\tG3P_HUMAN\tGAPDH\t335\tHomo sapiens\t24\t{sample_vals_2}\t{sample_vals_2}\n",
            encoding="utf-8",
        )
        (out_dir / "combined_peptide.tsv").write_text(
            f"Peptide Sequence\tPrev AA\tNext AA\tStart\tEnd\tPeptide Length\tCharges\tProtein\tGene\t{int_headers}\n"
            f"LVNEVTEFAK\tK\tT\t66\t75\t10\t2\tsp|P02768|ALBU_HUMAN\tALB\t{sample_vals_1}\n"
            f"GALQNIIPASTGAAK\tR\tA\t201\t215\t15\t2,3\tsp|P04406|G3P_HUMAN\tGAPDH\t{sample_vals_2}\n",
            encoding="utf-8",
        )
        (out_dir / "psm.tsv").write_text(
            "Spectrum\tPeptide\tModified Peptide\tCharge\tRetention\tObserved Mass\tProbability\tExpectation\tProtein\tGene\n"
            "run1.04120.04120.2\tLVNEVTEFAK\tLVNEVTEFAK\t2\t1842.4\t1149.615\t0.9998\t1.2e-09\tsp|P02768|ALBU_HUMAN\tALB\n"
            "run1.08914.08914.2\tGALQNIIPASTGAAK\tGALQNIIPASTGAAK\t2\t2615.9\t1411.792\t0.9994\t4.8e-08\tsp|P04406|G3P_HUMAN\tGAPDH\n",
            encoding="utf-8",
        )

        if str_params.get("diann.run-dia-nn") == "true":
            diann_dir = out_dir / "diann-output"
            diann_dir.mkdir(exist_ok=True)
            (diann_dir / "report.pg_matrix.tsv").write_text(
                "Protein.Group\tProtein.Ids\tProtein.Names\tGenes\t" + "\t".join(r.path for r in req.manifest) + "\n"
                "P02768\tP02768\tALBU_HUMAN\tALB\t" + "\t".join("5120400" for _ in req.manifest) + "\n",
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

        self._emit_log(
            job_id,
            "=============================================================ALL JOBS DONE IN 0.1 MINUTES=============================================================",
        )


JOB_MANAGER = JobManager()
