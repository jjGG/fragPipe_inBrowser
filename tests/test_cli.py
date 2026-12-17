from unittest.mock import patch

from fragpipe_web.cli import main


def test_server_is_local_by_default() -> None:
    with patch("fragpipe_web.cli.uvicorn.run") as run:
        assert main([]) == 0
    run.assert_called_once_with("fragpipe_web.main:app", host="127.0.0.1", port=8000)


def test_server_custom_host_and_port() -> None:
    with patch("fragpipe_web.cli.uvicorn.run") as run:
        assert main(["--host", "0.0.0.0", "--port", "8088"]) == 0  # noqa: S104
    run.assert_called_once_with("fragpipe_web.main:app", host="0.0.0.0", port=8088)  # noqa: S104
