"""FragPipe .fp-manifest, TMT annotation.txt, validation rules, and execution DAG builder.

Ported from:
- org.nesvilab.fragpipe.api.InputLcmsFile (manifest format, data-type inference, filename validation)
- org.nesvilab.fragpipe.tabs.TabDatabase (FASTA path validation)
- org.nesvilab.fragpipe.FragPipeMain & FragpipeRun (headless CLI & underlying Java/CLI tool DAG)
"""

from __future__ import annotations

import re
from pathlib import PurePosixPath
from typing import Any

from pydantic import BaseModel, Field

from .workflows import detect_active_tools

ALLOWED_DATA_TYPES = {"DDA", "DDA+", "DIA", "GPF-DIA", "DIA-Quant", "DIA-Lib"}
DISALLOWED_FILENAME_RE = re.compile(r"[^A-Za-z0-9\-_ +.\[\]()]")
DISALLOWED_DIR_RE = re.compile(r"[&.]")
DISALLOWED_EXP_RE = re.compile(r"[^A-Za-z0-9_]")
DISALLOWED_FASTA_RE = re.compile(r"[^A-Za-z0-9_:\\/.+\-]")


class ManifestRow(BaseModel):
    """Single LC-MS file entry in a FragPipe .fp-manifest table."""

    path: str
    experiment: str = ""
    bioreplicate: int | None = None
    data_type: str = Field("DDA", alias="dataType")
    bfabric_resource_id: int | None = Field(None, alias="bfabricResourceId")

    model_config = {"populate_by_name": True}


class TmtChannelRow(BaseModel):
    channel: str
    sample: str


class TmtExperimentAnnotation(BaseModel):
    experiment: str = "exp1"
    rows: list[TmtChannelRow] = Field(default_factory=list)


class ValidationIssue(BaseModel):
    severity: str  # "error" | "warning"
    target: str
    message: str


class PipelineCommandStep(BaseModel):
    step_number: int
    tool: str
    binary_type: str  # "java" | "binary" | "python"
    summary: str
    commandPreview: str


class ExecutionPlanPreview(BaseModel):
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
    return DISALLOWED_EXP_RE.sub("_", (exp or "").strip())


def parse_manifest_text(content: str) -> list[ManifestRow]:
    """Parse a tab-separated .fp-manifest file into ManifestRow objects."""
    rows: list[ManifestRow] = []
    for raw in content.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        parts = raw.rstrip("\r\n").split("\t")
        path = parts[0].strip()
        if not path:
            continue
        exp = sanitize_experiment_name(parts[1]) if len(parts) > 1 else ""
        rep: int | None = None
        if len(parts) > 2 and parts[2].strip():
            try:
                rep = int(parts[2].strip())
            except ValueError:
                rep = None
        dt = normalize_data_type(parts[3] if len(parts) > 3 else None, path)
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
    return "\n".join(lines) + ("\n" if lines else "")


def serialize_tmt_annotation(rows: list[TmtChannelRow]) -> str:
    """Serialize TMT channel-to-sample mapping for FragPipe *annotation.txt."""
    lines: list[str] = []
    for r in rows:
        sample = re.sub(r"\s+", "_", r.sample.strip()) if r.sample.strip() else f"Sample_{r.channel}"
        lines.append(f"{r.channel.strip()}\t{sample}")
    return "\n".join(lines) + ("\n" if lines else "")


def validate_inputs(
    params: dict[str, Any],
    manifest_rows: list[ManifestRow],
    tmt_annotations: list[TmtExperimentAnnotation] | None = None,
) -> list[ValidationIssue]:
    """Port of FragPipe GUI pre-flight checks (InputLcmsFile.java & TabDatabase.java)."""
    issues: list[ValidationIssue] = []

    if not manifest_rows:
        issues.append(
            ValidationIssue(
                severity="error",
                target="manifest",
                message="No LC-MS input files selected in the Workflow tab.",
            )
        )

    for r in manifest_rows:
        p = r.path.strip()
        p_obj = PurePosixPath(p.replace("\\", "/"))
        fn = p_obj.name
        parent = str(p_obj.parent)

        if not p.isascii():
            issues.append(
                ValidationIssue(
                    severity="warning",
                    target=fn or p,
                    message=f"Path '{p}' contains non-ASCII characters which can fail in MSFragger/Philosopher.",
                )
            )
        if " " in fn:
            issues.append(
                ValidationIssue(
                    severity="warning",
                    target=fn,
                    message=f"File name '{fn}' contains spaces (FragPipe recommends underscores only).",
                )
            )
        if fn.count(".") > 1:
            issues.append(
                ValidationIssue(
                    severity="warning",
                    target=fn,
                    message=f"File name '{fn}' contains multiple dots, which may break Philosopher pepXML matching.",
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
                    message=f"Directory '{parent}' contains spaces or '&', which FragPipe flags as unsafe.",
                )
            )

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
                message=f"FASTA path '{fasta_path}' contains spaces or special characters disallowed by FragPipe.",
            )
        )

    if str(params.get("tmtintegrator.run-tmtintegrator", "false")).lower() == "true":
        if not tmt_annotations or all(len(a.rows) == 0 for a in tmt_annotations):
            issues.append(
                ValidationIssue(
                    severity="warning",
                    target="tmtintegrator",
                    message="TMT-Integrator is enabled, but no TMT channel sample annotations are defined.",
                )
            )

    # FragpipeRun.java:252-267 output_format compatibility checks
    if str(params.get("run-validation-tab", "true")).lower() == "true" and str(
        params.get("run-psm-validation", "true")
    ).lower() == "true":
        out_fmt = str(params.get("msfragger.output_format", "pepXML_pin")).lower()
        if str(params.get("percolator.run-percolator", "false")).lower() == "true":
            if "pin" not in out_fmt or "pepxml" not in out_fmt:
                issues.append(
                    ValidationIssue(
                        severity="error",
                        target="msfragger.output_format",
                        message="Percolator is enabled, so msfragger.output_format must contain both 'pepXML' and 'pin' (e.g. pepXML_pin).",
                    )
                )
        elif str(params.get("peptide-prophet.run-peptide-prophet", "false")).lower() == "true":
            if "pepxml" not in out_fmt:
                issues.append(
                    ValidationIssue(
                        severity="error",
                        target="msfragger.output_format",
                        message="PeptideProphet is enabled, so msfragger.output_format must contain 'pepXML'.",
                    )
                )

    return issues


def build_pipeline_dag_preview(
    params: dict[str, str],
    manifest_rows: list[ManifestRow],
    threads: int,
    ram_gb: int,
    workdir: str,
) -> list[PipelineCommandStep]:
    """Generate a transparent preview of the exact Java/C++/Python tools FragpipeRun executes."""
    xmx = f"-Xmx{ram_gb if ram_gb > 0 else 32}G"
    fasta = params.get("database.db-path", "/databases/target_decoys.fasta") or "/databases/target_decoys.fasta"
    decoy_tag = params.get("database.decoy-tag", "rev_") or "rev_"
    sample_files = " ".join(r.path for r in manifest_rows[:2]) or "/data/sample_01.mzML"
    if len(manifest_rows) > 2:
        sample_files += f" ... (+{len(manifest_rows) - 2} more)"

    steps: list[PipelineCommandStep] = []
    n = 0

    def add(tool: str, btype: str, summary: str, cmd: str) -> None:
        nonlocal n
        n += 1
        steps.append(
            PipelineCommandStep(
                step_number=n,
                tool=tool,
                binary_type=btype,
                summary=summary,
                commandPreview=cmd,
            )
        )

    if params.get("diaumpire.run-diaumpire") == "true":
        add(
            "DIA-Umpire SE",
            "java",
            "Extract pseudo-MS2 spectra from DIA LC-MS files",
            f"java {xmx} -jar /fragpipe_bin/tools/DIA_Umpire_SE-2.3.3.jar {sample_files} umpire-se.params",
        )

    if params.get("diatracer.run-diatracer") == "true":
        add(
            "diaTracer",
            "java",
            "3D feature tracing and pseudo-MS2 generation for diaPASEF / DIA data",
            f"java {xmx} -jar /opt/fragpipe_tools/diaTracer.jar --threads {threads} --workDir {workdir} {sample_files}",
        )

    if params.get("msfragger.run-msfragger") == "true":
        tol_lo = params.get("msfragger.precursor_mass_lower", "-20")
        tol_hi = params.get("msfragger.precursor_mass_upper", "20")
        enzyme = params.get("msfragger.search_enzyme_name_1", "stricttrypsin")
        add(
            "MSFragger",
            "java",
            f"Ultrafast peptide database search (enzyme={enzyme}, precursor=[{tol_lo}, {tol_hi}])",
            f"java {xmx} -Dfile.encoding=UTF-8 -jar /opt/fragpipe_tools/MSFragger.jar {workdir}/fragger.params {sample_files}",
        )

    if params.get("crystalc.run-crystalc") == "true":
        add(
            "Crystal-C",
            "java",
            "Chimeric spectrum and artefact cleanup for open searches",
            f"java {xmx} -jar /fragpipe_bin/tools/original-crystalc-1.5.10.jar crystalc.params",
        )

    if params.get("run-validation-tab", "true") == "true":
        add(
            "Philosopher (Workspace & DB)",
            "binary",
            f"Initialize Philosopher workspace and annotate FASTA (decoy prefix '{decoy_tag}')",
            f"philosopher workspace --init --nocheck && philosopher database --annotate {fasta} --prefix {decoy_tag}",
        )

        if params.get("msbooster.run-msbooster") == "true":
            rt_m = params.get("msbooster.rt-model", "DIA-NN")
            sp_m = params.get("msbooster.spectra-model", "DIA-NN")
            add(
                "MSBooster",
                "java",
                f"Deep-learning RT ({rt_m}) & MS2 spectra ({sp_m}) rescoring feature prediction",
                f"java {xmx} -jar /fragpipe_bin/tools/MSBooster-1.4.14.jar --paramsList {workdir}/msbooster_params.txt --numThreads {threads}",
            )

        if params.get("run-psm-validation", "true") == "true":
            if params.get("percolator.run-percolator") == "true":
                opts = params.get("percolator.cmd-opts", "--only-psms --no-terminate --post-processing-tdc")
                add(
                    "Percolator",
                    "binary",
                    "Semi-supervised SVM PSM rescoring and q-value estimation",
                    f"percolator --num-threads {threads} {opts} --results-psms {workdir}/percolator_psms.tsv {workdir}/combined.pin",
                )
            elif params.get("peptide-prophet.run-peptide-prophet") == "true":
                opts = params.get("peptide-prophet.cmd-opts", "--decoyprobs --ppm --accmass --nonparam --expectscore")
                add(
                    "PeptideProphet",
                    "binary",
                    "Mixture-model PSM probability validation via Philosopher",
                    f"philosopher peptideprophet {opts} --database {fasta} --decoy {decoy_tag} *.pepXML",
                )

        if params.get("ptmprophet.run-ptmprophet") == "true":
            cmdline = params.get("ptmprophet.cmdline", "KEEPOLD STATIC EM=1")
            add(
                "PTMProphet",
                "binary",
                "Bayesian PTM site localization probability scoring",
                f"PTMProphetParser {cmdline} MAXTHREADS={threads} interact.pep.xml interact.ptm.pep.xml",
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
            flt = params.get("phi-report.filter", "--sequential --prot 0.01 --picked")
            add(
                "Philosopher (Filter & Report)",
                "binary",
                f"Multi-level FDR filtering ({flt}) and PSM/Peptide/Protein TSV table export",
                f"philosopher filter {flt} --pepxml {workdir} --protxml {workdir}/combined.prot.xml && philosopher report",
            )

    if params.get("ptmshepherd.run-shepherd") == "true":
        add(
            "PTM-Shepherd",
            "java",
            "Open-search mass shift histogramming, UniMod/Glyco annotation, and localization",
            f"java {xmx} -jar /fragpipe_bin/tools/ptmshepherd-3.0.11.jar {workdir}/shepherd.config",
        )

    if params.get("opair.run-opair") == "true":
        add(
            "O-Pair",
            "binary",
            "Paired HCD/ETD O-glycopeptide site-specific localization",
            f"dotnet /fragpipe_bin/tools/opair/MetaMorpheus.dll --opair {workdir}/opair.toml",
        )

    if params.get("mbg.run-mbg") == "true":
        add(
            "MBG",
            "java",
            "Mass-based glycan composition expansion and FDR control",
            f"java {xmx} -jar /fragpipe_bin/tools/MBG-0.3.6.jar --params {workdir}/mbg.params",
        )

    if params.get("quantitation.run-label-free-quant") == "true":
        if params.get("ionquant.run-ionquant") == "true":
            mbr = params.get("ionquant.mbr", "1")
            maxlfq = params.get("ionquant.maxlfq", "1")
            add(
                "IonQuant",
                "java",
                f"MS1 precursor quantification (MBR={mbr}, MaxLFQ={maxlfq})",
                f"java {xmx} -jar /opt/fragpipe_tools/IonQuant.jar --threads {threads} --mbr {mbr} --maxlfq {maxlfq} --filelist {workdir}/filelist_ionquant.txt",
            )
        elif params.get("freequant.run-freequant") == "true":
            ptw = params.get("freequant.rt-tol", "0.4")
            tol = params.get("freequant.mz-tol", "10")
            add(
                "FreeQuant (Philosopher)",
                "binary",
                f"MS1 peak quantification via Philosopher FreeQuant (rt={ptw} min, mz={tol} ppm)",
                f"philosopher freequant --dir {workdir} --ptw {ptw} --tol {tol}",
            )

    if params.get("tmtintegrator.run-tmtintegrator") == "true":
        ch = params.get("tmtintegrator.channel_num", "TMT-16")
        add(
            "TMT-Integrator",
            "java",
            f"Isobaric reporter ion normalization and multi-level summarization ({ch})",
            f"java {xmx} -jar /fragpipe_bin/tools/TMT-Integrator-6.1.3.jar {workdir}/tmt-i_param.yml",
        )

    if params.get("speclibgen.run-speclibgen") == "true":
        add(
            "EasyPQP (SpecLib)",
            "python",
            "Empirical spectral library generation and RT/IM alignment",
            f"python3.11 /fragpipe_bin/tools/speclib/gen_con_spec_lib.py --threads {threads} --workdir {workdir}",
        )

    if params.get("diann.run-dia-nn") == "true":
        qval = params.get("diann.q-value", "0.01")
        add(
            "DIA-NN",
            "binary",
            f"Deep neural network DIA precursor/protein quantification (q-value <= {qval})",
            f"diann --lib {workdir}/library.tsv --threads {threads} --qvalue {qval} --out {workdir}/diann-output/report.tsv",
        )

    return steps
