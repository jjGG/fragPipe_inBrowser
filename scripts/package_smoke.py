"""Build and inspect the FragPipe browser package without installing from PyPI."""

from __future__ import annotations

import configparser
import subprocess
import tempfile
import zipfile
from pathlib import Path

_ENTRY_POINT = "fragpipe_web.cli:main"


def _verify_wheel(wheel: Path) -> None:
    with zipfile.ZipFile(wheel) as archive:
        names = set(archive.namelist())
        required = {
            "fragpipe_web/__init__.py",
            "fragpipe_web/cli.py",
            "fragpipe_web/main.py",
            "fragpipe_web/data/workflows/LFQ-MBR.workflow",
            "fragpipe_web/static/index.html",
            "fragpipe_web/static/fragpipe/icon-workflow-16.png",
            "fragpipe_web/static/fragpipe/NOTICE.txt",
            "fragpipe_web/static/fragpipe/COPYING.txt",
            "fragpipe_web/py.typed",
        }
        if missing := required - names:
            raise RuntimeError(f"Wheel is missing package files: {sorted(missing)}")
        # Include the lazy grid and editor chunks, which aren't linked in index.html.
        static = Path("src/fragpipe_web/static")
        if not list((static / "assets").glob("*.js")):
            raise RuntimeError("Build the browser UI before verifying the wheel")
        for file in [
            static / "index.html",
            *(static / "assets").glob("*"),
            *(static / "fragpipe").glob("*"),
        ]:
            member = file.relative_to("src").as_posix()
            if file.read_bytes() != archive.read(member):
                raise RuntimeError(f"Wheel differs from the tested Vite build at {member}")

        entry_point_files = [name for name in names if name.endswith(".dist-info/entry_points.txt")]
        if len(entry_point_files) != 1:
            raise RuntimeError(f"Expected one entry_points.txt, found {entry_point_files}")

        parser = configparser.ConfigParser()
        parser.read_string(archive.read(entry_point_files[0]).decode())
        actual = parser["console_scripts"].get("fragpipe-web")
        if actual != _ENTRY_POINT:
            raise RuntimeError(f"Unexpected fragpipe-web entry point: {actual!r}")


def main() -> None:
    """Build an sdist and wheel, then inspect the wheel's public contract."""
    with tempfile.TemporaryDirectory(prefix="fragpipe-web-package-") as temp_dir:
        output_dir = Path(temp_dir)
        subprocess.run(["uv", "build", "--out-dir", str(output_dir)], check=True)
        wheels = list(output_dir.glob("*.whl"))
        if len(wheels) != 1:
            raise RuntimeError(f"Expected one wheel, found {wheels}")
        _verify_wheel(wheels[0])
        print(f"Package smoke passed: {wheels[0].name}")


if __name__ == "__main__":
    main()
