"""Check the actual subprocess boundary without a proprietary worker."""

import asyncio
import shlex
from pathlib import Path
from unittest.mock import AsyncMock, Mock

import pytest

from fragpipe_web.core import docker_runner as runner
from fragpipe_web.core import local_data
from fragpipe_web.core.manifest import TmtChannelRow


@pytest.fixture
def request_data(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> runner.JobSubmissionRequest:
    monkeypatch.setattr(local_data, "DATA_ROOT", tmp_path)
    monkeypatch.setattr(local_data, "HOST_DATA", Path("/host/my data"))
    monkeypatch.setattr(runner, "HOST_JOBS_ROOT", "/host/jobs")
    monkeypatch.setattr(runner, "HOST_DB_WORKSPACE", "/host/databases")
    monkeypatch.setattr(runner, "DEFAULT_TOOLS_FOLDER", "/host/diann")
    (tmp_path / "ref.fa").touch()
    (tmp_path / "sample.raw").touch()
    return runner.JobSubmissionRequest.model_validate(
        {
            "params": {
                "database.db-path": "ref.fa",
                "diann.run-diann": "true",
                "diann.executable-path": "/opt/diann/diann",
            },
            "manifest": [{"path": "sample.raw"}],
            "tmtAnnotations": [{}],
            "dryRun": True,
        }
    )


async def wait_for_logs(manager: runner.JobManager, job_id: str) -> list[str]:
    queue = manager.subscribe(job_id)
    lines: list[str] = []
    async with asyncio.timeout(5):
        while (line := await queue.get()) is not None:
            lines.append(line)
    manager.unsubscribe(job_id, queue)
    return lines


async def test_local_job_docker_boundary(
    request_data: runner.JobSubmissionRequest, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    manager = runner.JobManager(tmp_path)
    (tmp_path / "DIA results, set 1").mkdir()
    request_data.output_folder = "/work/DIA results, set 1"
    monkeypatch.delenv("FRAGPIPE_ENABLE_DOCKER_EXEC", raising=False)
    monkeypatch.setenv("FRAGPIPE_LOCAL_BIN", "")
    with pytest.raises(ValueError, match="disabled"):
        await manager.submit_job(request_data)
    monkeypatch.setenv("FRAGPIPE_ENABLE_DOCKER_EXEC", "1")
    launch = AsyncMock()
    process = launch.return_value
    process.stdout.readline.side_effect = [b"Worker log\n", b""]
    process.wait.return_value = 0
    monkeypatch.setattr(asyncio, "create_subprocess_exec", launch)
    job = await manager.submit_job(request_data)
    lines = await wait_for_logs(manager, job.job_id)
    assert job.status == "COMPLETED"
    assert job.log_lines[-1] == "Worker log"
    assert lines[0].startswith("[DOCKER]")
    assert await manager.cancel_job(job.job_id) == job
    assert job.status == "COMPLETED"
    args = launch.call_args.args
    assert list(args) == shlex.split(job.docker_cli)
    assert f'type=bind,"source=/host/jobs/DIA results, set 1/{job.job_id}",target=/job' in args
    assert "/host/my data:/data" in args
    assert "/host/diann:/opt/diann:ro" in args
    assert "--dry-run" in args
    root = Path(job.job_dir)
    assert root.parent == tmp_path / "DIA results, set 1"
    assert "/data/sample.raw" in (root / "fragpipe-files.fp-manifest").read_text()
    wf = (root / "fragpipe.workflow").read_text()
    assert "diann.executable-path=/opt/diann/diann" in wf
    assert "database.db-path=/data/ref.fa" in wf


async def test_failed_worker_resume(
    request_data: runner.JobSubmissionRequest, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FRAGPIPE_ENABLE_DOCKER_EXEC", "1")
    manager = runner.JobManager(tmp_path)
    (tmp_path / "original").mkdir()
    request_data.output_folder = "/work/original"
    process = AsyncMock()
    process.stdout.readline.return_value = b""
    process.wait.return_value = 7
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=process))
    job = await manager.submit_job(request_data)
    await wait_for_logs(manager, job.job_id)
    assert job.status == "FAILED"
    assert "code 7" in job.log_lines[-1]
    request_data.resume = True
    with pytest.raises(ValueError, match="failed or cancelled"):
        await manager.submit_job(request_data)
    request_data.resume_job_id = job.job_id
    request_data.manifest[0].experiment = "different"
    with pytest.raises(ValueError, match="original"):
        await manager.submit_job(request_data)
    request_data.manifest[0].experiment = ""
    request_data.tmt_annotations[0].rows = [TmtChannelRow(channel="126", sample="X")]
    with pytest.raises(ValueError, match="annotations"):
        await manager.submit_job(request_data)
    request_data.tmt_annotations.clear()
    process.stdout = None
    request_data.output_folder = "/work/different"
    resumed = await manager.submit_job(request_data)
    await wait_for_logs(manager, resumed.job_id)
    assert resumed.job_dir == job.job_dir
    assert "--resume" in resumed.docker_cli
    assert "without stdout" in resumed.log_lines[-1]


async def test_cancel_and_resume_simulation(
    request_data: runner.JobSubmissionRequest, tmp_path: Path
) -> None:
    manager = runner.JobManager(tmp_path)
    request_data.execution_mode = "simulate"
    job = await manager.submit_job(request_data)
    await asyncio.sleep(0)
    await manager.cancel_job(job.job_id)
    await wait_for_logs(manager, job.job_id)
    assert job.status == "CANCELLED"
    request_data.resume = True
    request_data.resume_job_id = job.job_id
    resumed = await manager.submit_job(request_data)
    await wait_for_logs(manager, resumed.job_id)
    assert resumed.status == "COMPLETED"
    assert resumed.job_id == job.job_id


@pytest.mark.parametrize("dia_nn", ["true", "false"])
async def test_simulation_output_layout(
    request_data: runner.JobSubmissionRequest,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    dia_nn: str,
) -> None:
    monkeypatch.setattr(asyncio, "sleep", AsyncMock())
    manager = runner.JobManager(tmp_path)
    request_data.execution_mode = "simulate"
    request_data.dry_run = False
    request_data.params.update(
        {"dia.run-dia-quant": "true", "diann.run-diann": dia_nn, "fragnovo.run-fragnovo": "true"}
    )
    job = await manager.submit_job(request_data)
    await wait_for_logs(manager, job.job_id)
    names = [f.name for f in job.output_files]
    assert ("report.pg_matrix.tsv" if dia_nn == "true" else "fragdia_protein.tsv") in names
    assert "denovo_candidates.tsv" in names
    request_data.params.update(
        {"dia.run-dia-quant": "false", "tmtintegrator.run-tmtintegrator": "true"}
    )
    tmt = await manager.submit_job(request_data)
    await wait_for_logs(manager, tmt.job_id)
    assert "abundance_gene_MD.tsv" in [f.name for f in tmt.output_files]


async def test_cancel_worker(
    request_data: runner.JobSubmissionRequest, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    manager = runner.JobManager(tmp_path)
    monkeypatch.setenv("FRAGPIPE_ENABLE_DOCKER_EXEC", "1")
    process = Mock(returncode=None)
    process.stdout.readline = asyncio.Event().wait
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=process))
    job = await manager.submit_job(request_data)
    await asyncio.sleep(0)
    queue = manager.subscribe(job.job_id)
    manager.unsubscribe(job.job_id, queue)
    await manager.cancel_job(job.job_id)
    process.terminate.assert_called_once()
    assert job.status == "CANCELLED"


async def test_native_local_fragpipe_execution_and_resolution(
    request_data: runner.JobSubmissionRequest, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("FRAGPIPE_ENABLE_DOCKER_EXEC", raising=False)
    monkeypatch.setenv("FRAGPIPE_LOCAL_BIN", "   ")
    assert runner.resolve_local_fragpipe() is None
    manager = runner.JobManager(tmp_path)
    request_data.execution_mode = "local"
    with pytest.raises(ValueError, match="FRAGPIPE_LOCAL_BIN"):
        await manager.submit_job(request_data)

    monkeypatch.setenv("FRAGPIPE_LOCAL_BIN", str(tmp_path / "missing_fragpipe"))
    assert runner.resolve_local_fragpipe() is None

    # Directory containing bin/fragpipe.bat should resolve to bin/fragpipe.bat
    fp_home = tmp_path / "FragPipe-25.0"
    (fp_home / "bin").mkdir(parents=True)
    bat = fp_home / "bin" / "fragpipe.bat"
    exe = fp_home / "bin" / "fragpipe.exe"
    bat.touch()
    exe.touch()
    monkeypatch.setenv("FRAGPIPE_LOCAL_BIN", str(fp_home))
    assert runner.resolve_local_fragpipe() == str(bat)
    # Pointing to fragpipe.exe prefers sibling fragpipe.bat for headless console streaming
    monkeypatch.setenv("FRAGPIPE_LOCAL_BIN", str(exe))
    assert runner.resolve_local_fragpipe() == str(bat)

    # Auto mode selects 'local' when Docker exec is disabled and FRAGPIPE_LOCAL_BIN is valid
    request_data.execution_mode = "auto"
    launch = AsyncMock()
    proc = launch.return_value
    proc.stdout.readline.side_effect = [b"Local FragPipe v25.0 finished\n", b""]
    proc.wait.return_value = 0
    monkeypatch.setattr(asyncio, "create_subprocess_exec", launch)
    job = await manager.submit_job(request_data)
    lines = await wait_for_logs(manager, job.job_id)
    assert job.execution_mode == "local"
    assert job.status == "COMPLETED"
    assert lines[0].startswith("[LOCAL]")
    assert launch.call_args.kwargs["env"] is None
    root = Path(job.job_dir)
    assert str(tmp_path / "sample.raw") in (root / "fragpipe-files.fp-manifest").read_text()
    assert f"database.db-path={tmp_path / 'ref.fa'}" in (root / "fragpipe.workflow").read_text()


async def test_native_local_fragpipe_bundled_jre_and_resume(
    request_data: runner.JobSubmissionRequest, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("FRAGPIPE_ENABLE_DOCKER_EXEC", raising=False)
    fp_home = tmp_path / "FragPipe-25.0"
    (fp_home / "bin").mkdir(parents=True)
    (fp_home / "jre" / "bin").mkdir(parents=True)
    bat = fp_home / "bin" / "fragpipe.bat"
    bat.touch()
    monkeypatch.setenv("FRAGPIPE_LOCAL_BIN", str(bat))
    monkeypatch.setenv("JAVA_HOME", "/legacy/java-8")
    manager = runner.JobManager(tmp_path)
    request_data.execution_mode = "local"
    request_data.tmt_annotations = [
        runner.TmtExperimentAnnotation(
            experiment="Plex1",
            rows=[TmtChannelRow(channel="126", sample="WT_1")],
        ),
        runner.TmtExperimentAnnotation(
            experiment="OtherPlex",
            rows=[TmtChannelRow(channel="126", sample="WT_2")],
        ),
    ]
    launch = AsyncMock()
    proc = launch.return_value
    proc.stdout.readline.side_effect = [b"Started with bundled JRE 17\n", b""]
    proc.wait.return_value = 0
    monkeypatch.setattr(asyncio, "create_subprocess_exec", launch)
    job = await manager.submit_job(request_data)
    lines = await wait_for_logs(manager, job.job_id)
    assert job.status == "COMPLETED"
    assert (tmp_path / "Plex1_annotation.txt").read_text(encoding="utf-8") == "126 WT_1\n"
    assert any("Using bundled Java runtime:" in line for line in lines)
    passed_env = launch.call_args.kwargs["env"]
    assert passed_env is not None
    assert passed_env["JAVA_HOME"] == str((fp_home / "jre").resolve())
    assert passed_env["PATH"].startswith(str((fp_home / "jre" / "bin").resolve()))

    # Resume preview & failure if executable disappears before _execute_local runs
    job.status = "FAILED"
    request_data.dry_run = False
    request_data.resume = True
    request_data.resume_job_id = job.job_id
    resumed_plan = runner.build_execution_preview(request_data, tmp_path, Path(job.job_dir))
    assert "--resume" in resumed_plan.headless_cli
    assert "--dry-run" not in resumed_plan.headless_cli
    calls = iter([str(bat), str(bat), None])
    monkeypatch.setattr(runner, "resolve_local_fragpipe", lambda: next(calls))
    vanished = await manager.submit_job(request_data)
    await wait_for_logs(manager, vanished.job_id)
    assert vanished.status == "FAILED"
    assert "unavailable" in vanished.log_lines[-1]
