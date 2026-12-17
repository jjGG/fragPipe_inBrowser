"""Start a local FragPipe web session."""

from __future__ import annotations

from typing import TYPE_CHECKING

import cyclopts
import uvicorn
from loguru import logger

if TYPE_CHECKING:
    from collections.abc import Sequence

app = cyclopts.App(name="fragpipe-web")


@app.default
def serve(*, host: str = "127.0.0.1", port: int = 8000) -> int:
    """Serve the local UI and API on the chosen interface (loopback by default)."""
    logger.info("Opening FragPipe on http://{}:{}", host, port)
    uvicorn.run("fragpipe_web.main:app", host=host, port=port)
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    """Dispatch the command line."""
    return app(argv, result_action="return_value")
