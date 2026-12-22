"""FragPipe v25.0 .fp-manifest, TMT annotation.txt, validation rules, and execution DAG builder.

Ported from Nesvilab/FragPipe v25.0:
- org.nesvilab.fragpipe.api.InputLcmsFile (manifest format, data-type inference, filename
validation)
- org.nesvilab.fragpipe.tabs.TabDatabase (FASTA path validation)
- org.nesvilab.fragpipe.tabs.TabQuant (single-quantification-step enforcement)
- org.nesvilab.fragpipe.tools.DiaQuantification (FragDIA vs DIA-NN & DIA input checks)
- org.nesvilab.fragpipe.FragPipeMain & FragpipeRun (headless CLI, --resume, TMT mass check, &
tool DAG)
"""

from __future__ import annotations

import re
from itertools import count
from pathlib import PurePosixPath
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from collections.abc import Callable
    from pathlib import Path

from pydantic import BaseModel, Field

from .workflows import parse_mods_table

ALLOWED_DATA_TYPES = {"DDA", "DDA+", "DIA", "GPF-DIA", "DIA-Quant", "DIA-Lib"}
DISALLOWED_FILENAME_RE = re.compile(r"[^A-Za-z0-9\-_ +.\[\]()]")
DISALLOWED_DIR_RE = re.compile(r"[&.]")
DISALLOWED_EXP_RE = re.compile(r"[^A-Za-z0-9_]")
DISALLOWED_FASTA_RE = re.compile(r"[^A-Za-z0-9_:\\/.+\-]")

TMT_SEARCH_MASSES: dict[str, float] = {
    "TMT-6": 229.16293,
    "TMT-10": 229.16293,
    "TMT-11": 229.16293,
    "TMT-16": 304.20715,
    "TMT-18": 304.20715,
    "TMT-35": 304.20715,
}
HYPERPLEX_PROBE_MASSES: tuple[float, ...] = (826.535, 831.5455, 836.5559)


class ManifestRow(BaseModel):
    """Single LC-MS file entry in a FragPipe .fp-manifest table."""

    path: str
    experiment: str = ""
    bioreplicate: int | None = None
    data_type: str = Field("DDA", alias="dataType")

    model_config = {"populate_by_name": True}


class TmtChannelRow(BaseModel):
    """Sample assignment for one TMT channel."""

    channel: str
    sample: str


class TmtExperimentAnnotation(BaseModel):
    """All channel assignments for a single experiment."""

    experiment: str = Field("exp1", pattern=r"^[A-Za-z0-9_]*$")
    rows: list[TmtChannelRow] = Field(default_factory=list[TmtChannelRow])


class ValidationIssue(BaseModel):
    """Preflight error or warning tied to an input or setting."""

    severity: str  # "error" | "warning"
    target: str
    message: str


class PipelineCommandStep(BaseModel):
    """Illustrative command for one step in the pipeline preview."""

    step_number: int
    tool: str
    binary_type: str  # "java" | "rust" | "binary" | "dotnet"
    summary: str
    command_preview: str = Field(alias="commandPreview")


class ExecutionPlanPreview(BaseModel):
    """Generated files, launch arguments and issues for review."""

    workflow_text: str
    manifest_text: str
    tmt_annotations: dict[str, str]
    headless_cli: str
    docker_cli: str
    active_tools: list[str]
    pipeline_steps: list[PipelineCommandStep]
    validation_issues: list[ValidationIssue]


def guess_data_type(file_path: str) -> str:
    """Port of InputLcmsFile.guessDataType(Path)."""
    low = file_path.lower()
    if "dda" in low or "_q1." in low or "_q2." in low or "_q3." in low or "_diatracer." in low:
        return "DDA"
    if "DIA" in file_path:
        return "DIA"
    if "WWA" in file_path:
        return "DDA+"
    return "DDA"


def normalize_data_type(dt: str | None, file_path: str = "") -> str:
    """Resolve an acquisition label or infer it from the filename."""
    if not dt or not dt.strip():
        return guess_data_type(file_path)
    mapping = {
        "dda": "DDA",
        "dda+": "DDA+",
        "dia": "DIA",
        "gpf-dia": "GPF-DIA",
        "dia-quant": "DIA-Quant",
        "dia-lib": "DIA-Lib",
    }
    return mapping.get(dt.strip().lower(), "DDA")


def sanitize_experiment_name(exp: str) -> str:
    """Replace characters unsupported in experiment names."""
    return DISALLOWED_EXP_RE.sub("_", (exp or "").strip())


def parse_manifest_text(content: str) -> list[ManifestRow]:
    """Parse a tab-separated .fp-manifest file into ManifestRow objects."""
    replicate_column, data_type_column = 2, 3
    rows: list[ManifestRow] = []
    for raw in content.removeprefix("\ufeff").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("//"):
            continue
        parts = raw.rstrip("\r\n").split("\t")
        path = parts[0].strip()
        if not path or path == "/":
            continue
        exp = sanitize_experiment_name(parts[1]) if len(parts) > 1 else ""
        rep: int | None = None
        if len(parts) > replicate_column and parts[replicate_column].strip():
            try:
                rep = int(parts[replicate_column].strip())
            except ValueError:
                continue
        dt = normalize_data_type(
            parts[data_type_column] if len(parts) > data_type_column else None, path
        )
        rows.append(ManifestRow(path=path, experiment=exp, bioreplicate=rep, dataType=dt))
    return rows


def serialize_manifest_text(rows: list[ManifestRow]) -> str:
    """Serialize ManifestRow entries to strict 4-column tab-separated .fp-manifest format."""
    lines: list[str] = []
    for r in rows:
        exp = sanitize_experiment_name(r.experiment)
        rep_str = "" if r.bioreplicate is None else str(r.bioreplicate)
        dt = normalize_data_type(r.data_type, r.path)
        lines.append(f"{r.path.strip()}\t{exp}\t{rep_str}\t{dt}")
    return "\n".join(lines)


def save_manifest(work_dir: Path, filename: str, rows: list[ManifestRow]) -> Path:
    """Save the manifest under a fresh name in the selected work folder."""
    name = filename.strip()
    if name.lower().endswith(".fp-manifest"):
        name = name[: -len(".fp-manifest")]
    stem = DISALLOWED_FILENAME_RE.sub("_", name)[:180].strip(" .") or "manifest"
    contents = serialize_manifest_text(rows).encode("utf-8")
    candidate = work_dir / f"{stem}.fp-manifest"
    suffixes = count(2)
    while True:
        try:
            output = candidate.open("xb")
        except FileExistsError:
            candidate = work_dir / f"{stem} ({next(suffixes)}).fp-manifest"
            continue
        try:
            with output:
                output.write(contents)
        except OSError:
            candidate.unlink(missing_ok=True)
            raise
        return candidate


def sanitize_tmt_sample(sample: str, channel: str) -> str:
    """Sanitize a TMT sample label using FragPipe's QuantLabelAnnotation pattern."""
    cleaned = re.sub(r"[^0-9A-Za-z_-]+", "_", sample.strip()).strip("_")
    return cleaned or f"Sample_{channel.strip()}"


def parse_tmt_annotation_text(content: str) -> list[TmtChannelRow]:
    """Parse a whitespace-separated FragPipe *annotation.txt file."""
    rows: list[TmtChannelRow] = []
    for raw in content.removeprefix("\ufeff").splitlines():
        parts = raw.strip().split(maxsplit=1)
        if not parts or parts[0].startswith("#"):
            continue
        channel, *rest = parts
        if not rest:
            message = f"Invalid line in annotation file (expected '<channel> <sample>'): {channel}"
            raise ValueError(message)
        rows.append(TmtChannelRow(channel=channel, sample=sanitize_tmt_sample(rest[0], channel)))
    return rows


def serialize_tmt_annotation(rows: list[TmtChannelRow]) -> str:
    """Serialize TMT channel-to-sample mapping for FragPipe *annotation.txt."""
    lines = [f"{r.channel.strip()} {sanitize_tmt_sample(r.sample, r.channel)}" for r in rows]
    return "\n".join(lines) + ("\n" if lines else "")


def validate_inputs(
    params: dict[str, Any],
    manifest_rows: list[ManifestRow],
    tmt_annotations: list[TmtExperimentAnnotation] | None = None,
) -> list[ValidationIssue]:
    """Check files, database, quantification and output settings before submission."""
    issues: list[ValidationIssue] = []

    if not manifest_rows:
        issues.append(
            ValidationIssue(
                severity="error",
                target="manifest",
                message="No LC-MS input files selected in the Workflow tab.",
            )
        )

    if (
        str(params.get("run-validation-tab", "true")) != "false"
        and str(params.get("msbooster.run-msbooster", "false")) == "true"
        and str(params.get("msbooster.model", "FragCast")) == "Koina"
        and not str(params.get("msbooster.koina-url", "")).strip()
    ):
        issues.append(
            ValidationIssue(
                severity="error",
                target="msbooster.koina-url",
                message="Koina server URL is required when MSBooster model is Koina (e.g. https://koina.wilhelmlab.org:443/v2/models/).",
            )
        )

    has_dia_input = _validate_paths(manifest_rows, issues)
    fasta_path = str(params.get("database.db-path", "")).strip()
    if not fasta_path:
        issues.append(
            ValidationIssue(
                severity="error",
                target="database.db-path",
                message="FASTA sequence database path is empty (configure in the Database tab).",
            )
        )
    elif DISALLOWED_FASTA_RE.search(fasta_path):
        issues.append(
            ValidationIssue(
                severity="warning",
                target="database.db-path",
                message=(
                    f"FASTA path '{fasta_path}' contains spaces or special characters disallowed "
                    "by FragPipe."
                ),
            )
        )

    _validate_quant(params, bool(manifest_rows), has_dia_input, issues)
    _validate_tmt(params, manifest_rows, tmt_annotations, issues)
    _validate_outputs(params, issues)
    return issues


def _validate_paths(manifest_rows: list[ManifestRow], issues: list[ValidationIssue]) -> bool:
    has_dia_input = False
    for r in manifest_rows:
        p = r.path.strip()
        p_obj = PurePosixPath(p.replace("\\", "/"))
        fn = p_obj.name
        parent = str(p_obj.parent)
        dt_norm = normalize_data_type(r.data_type, p)
        if dt_norm in ("DIA", "DIA-Quant"):
            has_dia_input = True

        if fn.lower().endswith("_diatracer.mzml"):
            issues.append(
                ValidationIssue(
                    severity="error",
                    target=fn,
                    message=(
                        "diaTracer output (*_diatracer.mzML) is not loaded directly in FragPipe "
                        "v25.0. Load the .d folder with data type DIA instead."
                    ),
                )
            )
        if not p.isascii():
            issues.append(
                ValidationIssue(
                    severity="warning",
                    target=fn or p,
                    message=(
                        f"Path '{p}' contains non-ASCII characters which can fail in "
                        "MSFragger/Philosopher."
                    ),
                )
            )
        if " " in fn:
            issues.append(
                ValidationIssue(
                    severity="warning",
                    target=fn,
                    message=f"File name '{fn}' contains spaces. Use underscores instead.",
                )
            )
        if fn.count(".") > 1:
            issues.append(
                ValidationIssue(
                    severity="warning",
                    target=fn,
                    message=(
                        f"File name '{fn}' contains multiple dots, which may break pepXML matching."
                    ),
                )
            )
        if DISALLOWED_FILENAME_RE.search(fn):
            issues.append(
                ValidationIssue(
                    severity="warning",
                    target=fn,
                    message=f"File name '{fn}' contains special characters disallowed by FragPipe.",
                )
            )
        if parent not in ("", ".") and (" " in parent or "&" in parent):
            issues.append(
                ValidationIssue(
                    severity="warning",
                    target=parent,
                    message=(
                        f"Directory '{parent}' contains spaces or '&', which FragPipe flags as "
                        "unsafe."
                    ),
                )
            )

    return has_dia_input


def _validate_quant(
    params: dict[str, Any], has_inputs: bool, has_dia_input: bool, issues: list[ValidationIssue]
) -> None:
    # TabQuant.java:266 headlessWorkflowRefusal — at most one quantification step runs
    active_quant_steps = [
        label
        for key, label in (
            ("quantitation.run-label-free-quant", "DDA MS1 (IonQuant)"),
            ("tmtintegrator.run-tmtintegrator", "DDA Isobaric (TMT-Integrator)"),
            ("dia.run-dia-quant", "DIA (FragDIA / DIA-NN)"),
        )
        if str(params.get(key, "false")).lower() == "true"
    ]
    if len(active_quant_steps) > 1:
        issues.append(
            ValidationIssue(
                severity="error",
                target="quant",
                message=(
                    "Only one quantification step can run in FragPipe v25.0, but multiple are "
                    f"enabled: {', '.join(active_quant_steps)}."
                ),
            )
        )

    # DiaQuantification.java:75 NO_DIA_NOTICE
    if (
        str(params.get("dia.run-dia-quant", "false")).lower() == "true"
        and has_inputs
        and not has_dia_input
    ):
        issues.append(
            ValidationIssue(
                severity="warning",
                target="dia.run-dia-quant",
                message=(
                    "DIA quantification is enabled, but no input file in the Workflow tab has "
                    "data type DIA or DIA-Quant."
                ),
            )
        )


def _validate_tmt_ref_tag(
    params: dict[str, Any],
    tmt_annotations: list[TmtExperimentAnnotation],
    issues: list[ValidationIssue],
) -> None:
    if str(params.get("tmtintegrator.add_Ref", "1")).strip() != "-1":
        return
    ref_tag = str(params.get("tmtintegrator.ref_tag", "")).strip()
    if not ref_tag:
        issues.append(
            ValidationIssue(
                severity="error",
                target="tmtintegrator.ref_tag",
                message="Ref sample tag cannot be empty when Define reference is Reference sample.",
            )
        )
        return
    if str(params.get("tmtintegrator.channel_num", "")) == "TMT-35":
        return
    for annot in tmt_annotations:
        if not annot.rows:
            continue
        matches = [
            row.sample
            for row in annot.rows
            if (clean := sanitize_tmt_sample(row.sample, row.channel)).upper() != "NA"
            and ref_tag in clean
        ]
        if len(matches) != 1:
            issues.append(
                ValidationIssue(
                    severity="error",
                    target="tmtintegrator.ref_tag",
                    message=(
                        f"Experiment '{annot.experiment}' needs exactly one reference channel "
                        f"containing '{ref_tag}' (found {len(matches)})."
                    ),
                )
            )


def _validate_tmt_samples(
    params: dict[str, Any],
    tmt_annotations: list[TmtExperimentAnnotation],
    issues: list[ValidationIssue],
) -> None:
    seen: set[str] = set()
    duplicates: list[str] = []
    for annot in tmt_annotations:
        for row in annot.rows:
            sample = sanitize_tmt_sample(row.sample, row.channel)
            if sample.upper() == "NA":
                continue
            if sample in seen and sample not in duplicates:
                duplicates.append(sample)
            seen.add(sample)
    if duplicates:
        issues.append(
            ValidationIssue(
                severity="error",
                target="tmtintegrator",
                message=(
                    "Duplicate TMT sample names are not allowed across experiments: "
                    f"{', '.join(duplicates)}."
                ),
            )
        )
    _validate_tmt_ref_tag(params, tmt_annotations, issues)


def _validate_tmt_plex_folders(
    manifest_rows: list[ManifestRow], issues: list[ValidationIssue]
) -> None:
    if any(normalize_data_type(r.data_type, r.path) != "DDA" for r in manifest_rows):
        issues.append(
            ValidationIssue(
                severity="error",
                target="tmtintegrator",
                message="TMT-Integrator supports DDA input files only.",
            )
        )
    folders_by_exp: dict[str, set[str]] = {}
    for row in manifest_rows:
        exp = sanitize_experiment_name(row.experiment) or "Plex1"
        parent = str(PurePosixPath(row.path.strip().replace("\\", "/")).parent)
        folders_by_exp.setdefault(exp, set()).add(parent)
    seen_folders: dict[str, str] = {}
    for exp, folders in folders_by_exp.items():
        if len(folders) > 1:
            issues.append(
                ValidationIssue(
                    severity="error",
                    target="tmtintegrator",
                    message=f"All LC-MS files in TMT experiment '{exp}' must be in one folder.",
                )
            )
            continue
        folder = next(iter(folders))
        if other := seen_folders.get(folder):
            issues.append(
                ValidationIssue(
                    severity="error",
                    target="tmtintegrator",
                    message=(
                        f"TMT experiments '{other}' and '{exp}' share folder '{folder}'. "
                        "Place each plex in its own folder so each has one *annotation.txt file."
                    ),
                )
            )
        else:
            seen_folders[folder] = exp


def _validate_tmt(
    params: dict[str, Any],
    manifest_rows: list[ManifestRow],
    tmt_annotations: list[TmtExperimentAnnotation] | None,
    issues: list[ValidationIssue],
) -> None:
    tolerance = 0.01
    # FragpipeRun.java:246 checkTmtMassSearched & TMT annotations check
    if str(params.get("tmtintegrator.run-tmtintegrator", "false")).lower() == "true":
        _validate_tmt_plex_folders(manifest_rows, issues)
        if not tmt_annotations or all(len(a.rows) == 0 for a in tmt_annotations):
            issues.append(
                ValidationIssue(
                    severity="warning",
                    target="tmtintegrator",
                    message=(
                        "TMT-Integrator is enabled, but no TMT channel sample annotations are "
                        "defined."
                    ),
                )
            )
        else:
            _validate_tmt_samples(params, tmt_annotations, issues)
        plex = str(params.get("tmtintegrator.channel_num", "TMT-16"))
        expected_mass = TMT_SEARCH_MASSES.get(plex)
        if (
            expected_mass is not None
            and str(params.get("msfragger.run-msfragger", "true")).lower() == "true"
        ):
            searched_mods = [
                m
                for m in (
                    parse_mods_table(str(params.get("msfragger.table.fix-mods", "")))
                    + parse_mods_table(str(params.get("msfragger.table.var-mods", "")))
                )
                if m.enabled and m.mass_delta != 0.0
            ]
            allowed_targets = (expected_mass, *HYPERPLEX_PROBE_MASSES)
            has_tmt_mod = any(
                any(abs(m.mass_delta - target) <= tolerance for target in allowed_targets)
                for m in searched_mods
            )
            if not has_tmt_mod:
                issues.append(
                    ValidationIssue(
                        severity="warning",
                        target="tmtintegrator.channel_num",
                        message=(
                            f"TMT-Integrator ({plex}) expects MSFragger to search a fixed/variable "
                            f"modification near +{expected_mass:.4f} Da (or hyperplex probe)."
                        ),
                    )
                )


def _validate_outputs(params: dict[str, Any], issues: list[ValidationIssue]) -> None:
    # FragpipeRun.java:230-245 output_format compatibility checks
    if (
        str(params.get("run-validation-tab", "true")).lower() == "true"
        and str(params.get("run-psm-validation", "true")).lower() == "true"
    ):
        out_fmt = str(params.get("msfragger.output_format", "pepXML_pin")).lower()
        if str(params.get("percolator.run-percolator", "false")).lower() == "true":
            if "pin" not in out_fmt or "pepxml" not in out_fmt:
                issues.append(
                    ValidationIssue(
                        severity="error",
                        target="msfragger.output_format",
                        message=(
                            "Percolator is enabled, so msfragger.output_format must contain both "
                            "'pepXML' and 'pin' (e.g. pepXML_pin)."
                        ),
                    )
                )
        elif (
            str(params.get("peptide-prophet.run-peptide-prophet", "false")).lower() == "true"
            and "pepxml" not in out_fmt
        ):
            issues.append(
                ValidationIssue(
                    severity="error",
                    target="msfragger.output_format",
                    message=(
                        "PeptideProphet is enabled, so msfragger.output_format must contain "
                        "'pepXML'."
                    ),
                )
            )


def build_pipeline_dag_preview(
    params: dict[str, str],
    manifest_rows: list[ManifestRow],
    threads: int,
    ram_gb: int,
    workdir: str,
) -> list[PipelineCommandStep]:
    """Preview the tools selected by the workflow settings."""
    xmx = f"-Xmx{ram_gb if ram_gb > 0 else 32}G"
    fasta = (
        params.get("database.db-path", "/databases/target_decoys.fasta")
        or "/databases/target_decoys.fasta"
    )
    decoy_tag = params.get("database.decoy-tag", "rev_") or "rev_"
    preview_limit = 2
    sample_files = " ".join(r.path for r in manifest_rows[:preview_limit]) or "/data/sample_01.mzML"
    if len(manifest_rows) > preview_limit:
        sample_files += f" ... (+{len(manifest_rows) - preview_limit} more)"

    has_bruker_dia = any(
        r.path.strip().lower().endswith(".d")
        and normalize_data_type(r.data_type, r.path) in ("DIA", "GPF-DIA", "DIA-Lib")
        for r in manifest_rows
    )

    steps: list[PipelineCommandStep] = []

    def add(tool: str, btype: str, summary: str, cmd: str) -> None:
        steps.append(
            PipelineCommandStep(
                step_number=len(steps) + 1,
                tool=tool,
                binary_type=btype,
                summary=summary,
                commandPreview=cmd,
            )
        )

    _preview_search(add, params, has_bruker_dia, workdir, xmx, threads, sample_files)
    _preview_validation(add, params, workdir, xmx, threads, fasta, decoy_tag)
    _preview_libraries(add, params, workdir, xmx, threads, fasta)
    _preview_quantitation(add, params, workdir, xmx, threads)
    _preview_reports(add, params, workdir, xmx)
    return steps


def _preview_search(
    add: Callable[[str, str, str, str], None],
    params: dict[str, str],
    has_bruker_dia: bool,
    workdir: str,
    xmx: str,
    threads: int,
    sample_files: str,
) -> None:
    if params.get("diaumpire.run-diaumpire") == "true":
        add(
            "DIA-Umpire SE (2.4.0)",
            "java",
            "Extract pseudo-MS2 spectra from DIA LC-MS files",
            (
                f"java {xmx} -jar "
                "/fragpipe_bin/current/tools/supporting/dia-umpire/DIA_Umpire_SE-2.4.0.jar "
                f"{sample_files} umpire-se.params"
            ),
        )

    if has_bruker_dia and (
        params.get("msfragger.run-msfragger") == "true"
        or params.get("fragnovo.run-fragnovo") == "true"
    ):
        add(
            "diaTracer (3.1.5 Rust)",
            "rust",
            (
                "Automatic 5x-faster Rust 3D feature tracing & pseudo-MS2 generation for Bruker "
                ".d DIA files"
            ),
            (
                f"/fragpipe_bin/current/tools/engines/diatracer/diatracer --threads {threads} "
                f"--workDir {workdir} {sample_files}"
            ),
        )

    fasta = params.get("database.db-path") or "/databases/target_decoys.fasta"
    if params.get("fragmeta.run-fragmeta") == "true":
        host = params.get("fragmeta.host-name", "Homo sapiens")
        add(
            "FragMeta (1.1.4 Rust)",
            "rust",
            f"Two-pass metaproteomics database refinement & taxonomy filtering (host={host})",
            (
                f"/fragpipe_bin/current/tools/supporting/fragmeta/fragmeta --fasta {fasta} "
                f"--threads {threads} --out {workdir}/fragmeta_db.fas"
            ),
        )

    if params.get("msfragger.run-msfragger") == "true":
        tol_lo = params.get("msfragger.precursor_mass_lower", "-20")
        tol_hi = params.get("msfragger.precursor_mass_upper", "20")
        enzyme = params.get("msfragger.search_enzyme_name_1", "stricttrypsin")
        try:
            slices = int(params.get("msfragger.misc.slice-db", "1") or "1")
        except ValueError:
            slices = 1
        if slices > 1:
            add(
                "FragDbSplitter (1.0.12) + MSFragger (4.5)",
                "java",
                (
                    f"Split-database search ({slices} target/decoy-balanced partitions, enzyme="
                    f"{enzyme})"
                ),
                (
                    f"java {xmx} -jar "
                    "/fragpipe_bin/current/tools/supporting"
                    "/fragdbsplitter/FragDbSplitter-1.0.12.jar "
                    f"{slices} /fragpipe_bin/current/tools/engines/msfragger/MSFragger-4.5.jar "
                    f"{workdir}/fragger.params {sample_files}"
                ),
            )
        else:
            add(
                "MSFragger (4.5)",
                "java",
                (
                    "Ultrafast peptide search + built-in open-search artifact removal (enzyme="
                    f"{enzyme}, precursor=[{tol_lo}, {tol_hi}])"
                ),
                (
                    f"java {xmx} -Dfile.encoding=UTF-8 -jar "
                    f"/fragpipe_bin/current/tools/engines/msfragger/MSFragger-4.5.jar {workdir}"
                    f"/fragger.params {sample_files}"
                ),
            )


def _preview_validation(
    add: Callable[[str, str, str, str], None],
    params: dict[str, str],
    workdir: str,
    xmx: str,
    threads: int,
    fasta: str,
    decoy_tag: str,
) -> None:
    if params.get("run-validation-tab", "true") == "true":
        add(
            "Philosopher (5.2.0-RC6 Workspace & DB)",
            "binary",
            f"Initialize Philosopher workspace and annotate FASTA (decoy prefix '{decoy_tag}')",
            (
                "philosopher workspace --init --nocheck && philosopher database --annotate "
                f"{fasta} --prefix {decoy_tag}"
            ),
        )

        if params.get("msbooster.run-msbooster") == "true":
            model_src = params.get("msbooster.model", "FragCast")
            add(
                "MSBooster (1.18.0) + FragCast (0.11.1)",
                "java",
                (
                    "CPU-native deep-learning RT, IM & MS2 rescoring feature prediction (model="
                    f"{model_src})"
                ),
                (
                    f"java {xmx} -jar "
                    "/fragpipe_bin/current/tools/supporting/msbooster/MSBooster-1.18.0.jar "
                    f"--paramsList {workdir}/msbooster_params.txt --numThreads {threads}"
                ),
            )

        if params.get("run-psm-validation", "true") == "true":
            if params.get("percolator.run-percolator") == "true":
                opts = params.get(
                    "percolator.cmd-opts", "--only-psms --no-terminate --post-processing-tdc"
                )
                add(
                    "Percolator (3.7.1)",
                    "binary",
                    "Semi-supervised SVM PSM rescoring and q-value estimation",
                    (
                        f"percolator --num-threads {threads} {opts} --results-psms {workdir}"
                        f"/percolator_psms.tsv {workdir}/combined.pin"
                    ),
                )
            elif params.get("peptide-prophet.run-peptide-prophet") == "true":
                opts = params.get(
                    "peptide-prophet.cmd-opts",
                    "--decoyprobs --ppm --accmass --nonparam --expectscore",
                )
                add(
                    "PeptideProphet",
                    "binary",
                    "Mixture-model PSM probability validation via Philosopher",
                    (
                        f"philosopher peptideprophet {opts} --database {fasta} --decoy {decoy_tag} "
                        "*.pepXML"
                    ),
                )

        if params.get("ptmprophet-rs.run-ptmprophet-rs") == "true":
            cmdline = params.get(
                "ptmprophet-rs.cmdline", "--no-stack --static --frag-ppm-tol 10 --em 1"
            )
            add(
                "PTMProphet-rs (0.2.3 Rust)",
                "rust",
                "40x-faster deterministic multi-threaded EM PTM site localization",
                (
                    "/fragpipe_bin/current/tools/supporting/ptmprophet-rs/ptmprophet-rs --threads "
                    f"{threads} {cmdline} {workdir}"
                ),
            )

        if params.get("protein-prophet.run-protein-prophet") == "true":
            opts = params.get("protein-prophet.cmd-opts", "--maxppmdiff 2000000")
            add(
                "ProteinProphet",
                "binary",
                "Protein inference and parsimony grouping",
                f"philosopher proteinprophet {opts} --output combined interact-*.pep.xml",
            )

        if params.get("phi-report.run-report") == "true":
            flt = params.get("phi-report.filter", "--sequential --prot 0.01")
            grp = params.get("phi-report.group-fdr", "none")
            add(
                "Philosopher (Filter & Report)",
                "binary",
                (
                    f"Multi-level FDR filtering ({flt}, group-fdr={grp}) and "
                    "PSM/Ion/Peptide/Protein TSV export"
                ),
                (
                    f"philosopher filter {flt} --pepxml {workdir} --protxml {workdir}"
                    "/combined.prot.xml && philosopher report"
                ),
            )


def _preview_libraries(
    add: Callable[[str, str, str, str], None],
    params: dict[str, str],
    workdir: str,
    xmx: str,
    threads: int,
    fasta: str,
) -> None:
    if params.get("fragnovo.run-fragnovo") == "true":
        fn_model = params.get("fragnovo.model", "DDA")
        fn_thresh = params.get("fragnovo.score-threshold", "0.80")
        add(
            "FragNovo (0.10.0 Rust)",
            "rust",
            (
                f"CPU de novo peptide sequencing (model={fn_model}, score >= {fn_thresh}) & "
                "psm.tsv integration"
            ),
            (
                f"/fragpipe_bin/current/tools/engines/fragnovo/fragnovo --model {fn_model} "
                f"--threads {threads} --threshold {fn_thresh} --workdir {workdir}"
            ),
        )

    if params.get("glycoshepherd.run-glycoshepherd") == "true":
        gfdr = params.get("glycoshepherd.glyco_fdr", "0.01")
        add(
            "GlycoShepherd (0.3.3)",
            "java",
            f"N/O-glycan composition assignment and decoy-glycan FDR control (q <= {gfdr})",
            (
                f"java {xmx} -jar "
                "/fragpipe_bin/current/tools/supporting/glyco-shepherd/GlycoShepherd-0.3.3.jar "
                f"{workdir}/glycoshepherd.config"
            ),
        )

    if params.get("opair.run-opair") == "true":
        add(
            "O-Pair (1.2.1)",
            "dotnet",
            "Paired HCD/ETD O-glycopeptide site-specific localization",
            (
                "dotnet /fragpipe_bin/current/tools/supporting/opair/MetaMorpheus.dll --opair "
                f"{workdir}/opair.toml"
            ),
        )

    if params.get("mbg.run-mbg") == "true":
        add(
            "MBG (0.4.0)",
            "java",
            "Mass-based glycan composition expansion and RT/IM shift modeling",
            (
                f"java {xmx} -jar /fragpipe_bin/current/tools/supporting/mbg/MBG-0.4.0.jar "
                f"--params {workdir}/mbg.params"
            ),
        )

    if params.get("speclibgen.run-speclibgen") == "true":
        add(
            "FragSpecLib (0.8.1 Rust)",
            "rust",
            "26x-faster multi-threaded empirical spectral library generation (library.parquet)",
            (
                "/fragpipe_bin/current/tools/supporting/fragspeclib/fragspeclib --threads "
                f"{threads} --out {workdir}/library.parquet"
            ),
        )

    if params.get("transfer-learning.run-transfer-learning") == "true":
        add(
            "FragCast (0.11.1 Transfer Learning)",
            "rust",
            "CPU fine-tuning of experiment-specific RT, IM (1/K0), and MS2 intensity models",
            (
                "/fragpipe_bin/current/tools/engines/fragcast/fragcast fine-tune --threads "
                f"{threads} --workdir {workdir}"
            ),
        )

    if params.get("pred-spec-lib.run-pred-spec-lib") == "true":
        src = params.get("pred-spec-lib.peptides-to-predict", "Whole FASTA file")
        fmt = params.get("pred-spec-lib.output-format", "parquet")
        add(
            "FragCast (0.11.1 Predicted Library)",
            "rust",
            f"CPU-predicted spectral library generation ({src} -> .{fmt})",
            (
                "/fragpipe_bin/current/tools/engines/fragcast/fragcast predict-lib --fasta "
                f"{fasta} --format {fmt} --threads {threads} --out {workdir}/predicted_library."
                f"{fmt}"
            ),
        )


def _preview_quantitation(
    add: Callable[[str, str, str, str], None],
    params: dict[str, str],
    workdir: str,
    xmx: str,
    threads: int,
) -> None:
    if params.get("quantitation.run-label-free-quant") == "true":
        mbr = params.get("ionquant.mbr", "1")
        maxlfq = params.get("ionquant.maxlfq", "1")
        add(
            "IonQuant (1.17.3)",
            "java",
            f"DDA MS1 precursor & labeling quantification (MBR={mbr}, MaxLFQ={maxlfq})",
            (
                f"java {xmx} -jar /fragpipe_bin/current/tools/engines/ionquant/IonQuant-1.17.3.jar "
                f"--threads {threads} --mbr {mbr} --maxlfq {maxlfq} --filelist {workdir}"
                "/filelist_ionquant.txt"
            ),
        )

    if params.get("tmtintegrator.run-tmtintegrator") == "true":
        ch = params.get("tmtintegrator.channel_num", "TMT-16")
        add(
            "TMT-Integrator (6.4.2)",
            "java",
            f"Isobaric & hyperplexed reporter ion normalization and summarization ({ch})",
            (
                f"java {xmx} -jar "
                "/fragpipe_bin/current/tools/supporting/tmt-integrator/TMT-Integrator-6.4.2.jar "
                f"{workdir}/tmt-i_param.yml"
            ),
        )

    if params.get("dia.run-dia-quant") == "true":
        if params.get("diann.run-diann") == "true":
            qval = params.get("diann.global-precursor-qvalue", "0.01")
            add(
                "DIA-NN + FragReporter (1.2.1)",
                "binary",
                (
                    "External DIA-NN quantification + FragReporter multi-level Q-value reports (q "
                    f"<= {qval})"
                ),
                (
                    f"diann --lib {workdir}/library.tsv --threads {threads} --out {workdir}"
                    f"/dia-quant-output/report.tsv && java {xmx} -jar FragReporter-1.2.1.jar "
                    f"{workdir}/dia-quant-output"
                ),
            )
        else:
            second_search = params.get("fragdia.two-pass", "true")
            imode = params.get("fragdia.intensity-mode", "blend")
            add(
                "FragDIA (0.13.0 Rust)",
                "rust",
                (
                    "Native peptide-centric DIA search, site localization & quantification "
                    f"(two-pass={second_search}, mode={imode})"
                ),
                (
                    f"/fragpipe_bin/current/tools/engines/fragdia/fragdia --threads {threads} "
                    f"--intensity-mode {imode} {'--two-pass ' if second_search == 'true' else ''}"
                    f"--out {workdir}/dia-quant-output"
                ),
            )


def _preview_reports(
    add: Callable[[str, str, str, str], None], params: dict[str, str], workdir: str, xmx: str
) -> None:
    if params.get("skyline.run-skyline") == "true":
        add(
            "Skyline (21.2)",
            "dotnet",
            "Generate Skyline targeted/DIA document and FragReporter tables",
            f"SkylineCmd --in={workdir}/skyline_template.sky --import-all={workdir}",
        )

    if params.get("glycoreporter.run-glycoreporter") == "true":
        add(
            "GlycoReporter (0.3.2)",
            "java",
            "Multi-level glycoform, glycosite, glycan-type & site-occupancy quantitative summaries",
            (
                f"java {xmx} -jar "
                "/fragpipe_bin/current/tools/supporting/glyco-reporter/GlycoReporter-0.3.2.jar "
                f"{workdir}"
            ),
        )

    if params.get("fpopreporter.run-fpopreporter") == "true":
        metric = params.get("fpopreporter.report_metric", "Extent of modification (EOM)")
        add(
            "FPOP-Reporter (0.3.1)",
            "java",
            f"FPOP peptide and site modification stoichiometry ({metric})",
            (
                f"java {xmx} -jar "
                "/fragpipe_bin/current/tools/supporting/fpop-reporter/FPOP-Reporter-0.3.1.jar "
                f"{workdir}"
            ),
        )

    if params.get("ptmshepherd.run-shepherd") == "true":
        add(
            "PTM-Shepherd (3.2.1)",
            "java",
            (
                "Open & mass-offset search mass-shift profiling, localization, and diagnostic ion "
                "mining"
            ),
            (
                f"java {xmx} -jar "
                "/fragpipe_bin/current/tools/supporting/ptm-shepherd/ptmshepherd-3.2.1.jar "
                f"{workdir}/shepherd.config"
            ),
        )

    if params.get("saintexpress.run-saint-express") == "true":
        add(
            "SAINTexpress (3.6.1)",
            "binary",
            "Affinity purification mass spectrometry (AP-MS) interaction scoring",
            f"SAINTexpress-spc {workdir}/inter.txt {workdir}/prey.txt {workdir}/bait.txt",
        )

    fragviz_flags = "--summary"
    if params.get("tab-run.export_matched_fragments") == "true":
        fragviz_flags = "--annotate --summary"
    add(
        "FragViz (0.6.10 Rust)",
        "rust",
        "Generate summary QC report (fragpipe-report.pdf)"
        + (" & annotate matched MS2 fragments in psm.tsv" if "--annotate" in fragviz_flags else ""),
        (
            f"/fragpipe_bin/current/tools/supporting/fragviz/fragviz {fragviz_flags} --workdir "
            f"{workdir}"
        ),
    )
