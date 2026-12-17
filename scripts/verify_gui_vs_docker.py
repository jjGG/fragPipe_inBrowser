#!/usr/bin/env python3
"""CLI QA tool to verify parity between Windows FragPipe GUI and Linux Docker Headless runs.

Usage:
  uv run python scripts/verify_gui_vs_docker.py \
      --gui-workflow /path/to/gui/fragpipe.workflow \
      --web-workflow /path/to/web/fragpipe.workflow \
      --gui-manifest /path/to/gui/fragpipe-files.fp-manifest \
      --web-manifest /path/to/web/fragpipe-files.fp-manifest \
      --gui-results  /path/to/gui_output_dir \
      --docker-results /path/to/docker_output_dir
"""

from __future__ import annotations

import argparse
from pathlib import Path

from fragpipe_web.core.equivalence import (
    compare_fragpipe_outputs,
    compare_manifests,
    compare_workflows,
)


def _check_workflow(gui: Path, web: Path) -> bool:
    wf_rep = compare_workflows(
        gui.read_text(encoding="utf-8", errors="replace"),
        web.read_text(encoding="utf-8", errors="replace"),
    )
    status = "PASS" if wf_rep.equivalent else "FAIL"
    print(f"[{status}] Workflow Comparison ({wf_rep.compared_key_count} effective keys compared)")
    if not wf_rep.equivalent:
        if wf_rep.missing_keys:
            print(f"  Missing keys: {wf_rep.missing_keys}")
        if wf_rep.extra_keys:
            print(f"  Extra keys:   {wf_rep.extra_keys}")
        for d in wf_rep.value_diffs:
            print(f"  Diff [{d.key}]: GUI='{d.reference}' vs WEB='{d.candidate}'")

    return wf_rep.equivalent


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify FragPipe GUI vs Web/Docker equivalence.")
    parser.add_argument(
        "--gui-workflow", type=Path, help="Reference .workflow saved from FragPipe Desktop GUI"
    )
    parser.add_argument(
        "--web-workflow", type=Path, help="Candidate .workflow exported by fragpipe-web"
    )
    parser.add_argument(
        "--gui-manifest", type=Path, help="Reference .fp-manifest from FragPipe Desktop GUI"
    )
    parser.add_argument(
        "--web-manifest", type=Path, help="Candidate .fp-manifest from fragpipe-web"
    )
    parser.add_argument("--gui-results", type=Path, help="Reference FragPipe GUI output directory")
    parser.add_argument(
        "--docker-results", type=Path, help="Candidate Docker headless output directory"
    )
    parser.add_argument(
        "--min-jaccard",
        type=float,
        default=0.995,
        help="Minimum ID Jaccard overlap (default: 0.995)",
    )
    parser.add_argument(
        "--min-r2",
        type=float,
        default=0.999,
        help="Minimum quantification Pearson R^2 (default: 0.999)",
    )
    args = parser.parse_args()

    any_checked = False
    all_ok = True

    if args.gui_workflow and args.web_workflow:
        any_checked = True
        all_ok = _check_workflow(args.gui_workflow, args.web_workflow)
    if args.gui_manifest and args.web_manifest:
        any_checked = True
        m_rep = compare_manifests(
            args.gui_manifest.read_text(encoding="utf-8", errors="replace"),
            args.web_manifest.read_text(encoding="utf-8", errors="replace"),
        )
        status = "PASS" if m_rep.equivalent else "FAIL"
        print(
            f"[{status}] Manifest Comparison (GUI={m_rep.row_count_reference} rows, WEB="
            f"{m_rep.row_count_candidate} rows)"
        )
        if not m_rep.equivalent:
            all_ok = False
            for msg in m_rep.mismatches:
                print(f"  {msg}")

    if args.gui_results and args.docker_results:
        any_checked = True
        out_rep = compare_fragpipe_outputs(
            args.gui_results,
            args.docker_results,
            id_jaccard_min=args.min_jaccard,
            quant_r2_min=args.min_r2,
        )
        status = "PASS" if out_rep.passed else "FAIL"
        print(
            f"[{status}] Proteomics Output Table Equivalence ({len(out_rep.tables_checked)} "
            "tables checked)"
        )
        for t in out_rep.tables_checked:
            t_stat = "PASS" if t.passed else "FAIL"
            print(
                f"  [{t_stat}] {t.table_name}: Jaccard={t.id_jaccard:.5f}, "
                f"Min R^2={t.min_pearson_r2:.6f}, MedianRelErr={t.median_rel_error:.6f} ({t.notes})"
            )
        if not out_rep.passed:
            all_ok = False

    if not any_checked:
        parser.print_help()
        return 2

    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
