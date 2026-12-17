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
