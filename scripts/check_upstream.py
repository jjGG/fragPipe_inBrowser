"""Compare bundled workflow resources with a local FragPipe 25.0 source archive."""

from __future__ import annotations

import argparse
import re
from pathlib import Path
from zipfile import ZipFile

from fragpipe_web.core.workflows import FRAGPIPE_TABS

DATA = Path(__file__).resolve().parents[1] / "src/fragpipe_web/data"
GUI = "FragPipe-GUI/src/main/java/org/nesvilab/fragpipe/"


def _check_interface(source: ZipFile, gui: str) -> None:
    tab_ids = {
        "Config": "config",
        "Workflow": "workflow",
        "DiaPseudoMS2": "dia-pseudo-ms2",
        "Db": "database",
        "Fragger": "msfragger",
        "Validation": "validation",
        "DeNovo": "denovo",
        "Glyco": "glyco",
        "LibraryBuilder": "library-builder",
        "Quant": "quant",
        "Skyline": "skyline",
        "Reports": "special-reports",
        "Run": "run",
        "Downstream": "downstream",
    }
    desktop = source.read(gui + "Fragpipe.java").decode()
    names = re.findall(r"addTab\(tp, uiTab(\w+)\);", desktop)
    if [tab_ids.get(name) for name in names] != [tab["id"] for tab in FRAGPIPE_TABS]:
        raise SystemExit(f"Desktop tab order differs: {names}")
    launcher = source.read(gui + "FragPipeMain.java").decode()
    flags = {
        "--headless",
        "--workflow",
        "--manifest",
        "--workdir",
        "--ram",
        "--threads",
        "--resume",
        "--dry-run",
    }
    supported = set(re.findall(r'flag.equalsIgnoreCase\("([^"]+)"\)', launcher))
    if missing := flags - supported:
        raise SystemExit(f"Unknown worker arguments: {sorted(missing)}")
    print(f"{len(names)} tabs match desktop order. All {len(flags)} worker flags recognized.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    with ZipFile(args.archive) as source:
        root = "FragPipe-25.0/"
        _check_interface(source, root + GUI)
        workflows = {
            name.removeprefix(root)
            for name in source.namelist()
            if name.startswith(root + "workflows/") and name.endswith(".workflow")
        }
        local = {path.relative_to(DATA).as_posix() for path in DATA.glob("workflows/*.workflow")}
        if not workflows or local != workflows:
            raise SystemExit(f"Workflow sets differ: {sorted(local ^ workflows)}")
        resources = {
            **{name: name for name in workflows},
            "ui.translations": GUI + "ui.translations",
            "enzyme-defs-supported.txt": GUI + "tools/fragger/enzyme-defs-supported.txt",
        }
        for path, original in resources.items():
            if (DATA / path).read_bytes() != source.read(root + original):
                raise SystemExit(f"Content differs: {path}")
    print(
        f"{len(workflows)} workflows, UI translations and enzyme definitions match FragPipe 25.0."
    )


if __name__ == "__main__":
    main()
