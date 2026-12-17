"""FragPipe v25.0 .workflow parser, serializer, modification codec, and schema catalog.

Reverse-engineered directly from Nesvilab/FragPipe v25.0:
- org.nesvilab.fragpipe.Fragpipe (14 consolidated FlatLaf GUI tabs)
- org.nesvilab.fragpipe.tabs.TabWorkflow (74 built-in .workflow presets & orderBuiltInWorkflows)
- org.nesvilab.fragpipe.tabs.TabQuant (mutually exclusive MS1 / Isobaric / DIA quantification)
- org.nesvilab.fragpipe.tabs.TabLibraryBuilder (Empirical FragSpecLib, Transfer Learning,
Predicted FragCast)
- org.nesvilab.fragpipe.tabs.TabDeNovo (FragNovo CPU de novo sequencing & LoRA fine-tuning)
- org.nesvilab.fragpipe.tabs.TabReports (Special Reports: GlycoReporter, FPOP-Reporter, PTM-
Shepherd)
- org.nesvilab.fragpipe.tools.fragger.Mod (fix-mods and var-mods table codec)
- org.nesvilab.fragpipe.tools.fragger.EnzymeProvider (enzyme-defs-supported.txt, 23 enzymes
incl. HTA)
- org.nesvilab.fragpipe.tools.tmtintegrator.QuantLabel (TMT / iTRAQ / Hyperplexing channels)
- org.nesvilab.fragpipe/ui.translations (GUI dropdown <-> .workflow value mappings)
"""

from __future__ import annotations

import re
from ctypes import c_float
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
WORKFLOWS_DIR = DATA_DIR / "workflows"
UI_TRANSLATIONS_PATH = DATA_DIR / "ui.translations"
ENZYME_DEFS_PATH = DATA_DIR / "enzyme-defs-supported.txt"

# Pinned presets matching TabWorkflow.orderBuiltInWorkflows() + high-frequency workflows
PINNED_WORKFLOWS: list[str] = [
    "Basic-Search",
    "Open",
    "Mass-Offset-CommonPTMs",
    "LFQ-MBR",
    "DIA-PredLib",
    "DIA-EmpLib",
    "TMT16",
    "TMT10",
    "LFQ-phospho",
    "Nonspecific-HLA-denovo",
]

# Legacy v24.0 keys dropped on load by FragPipe v25.0 (Fragpipe.java:195-226)
LEGACY_V24_DROPPED_KEYS: set[str] = {
    "fragpipe-config.bin-diann",
    "workflow.input.data-type.im-ms",
    "workflow.input.data-type.regular-ms",
    "tab-run.write_summary_report",
    "freequant.run-freequant",
    "freequant.rt-tol",
    "freequant.mz-tol",
    "ionquant.run-ionquant",
    "msbooster.custom-mods",
    "fragnovo.fragmentation",
    "diatracer.run-diatracer",
    "diann.run-dia-nn",
}

LEGACY_V24_DROPPED_PREFIXES: tuple[str, ...] = (
    "crystalc.",
    "ptmprophet.",
    "fpop.",
    "metaproteomics.",
)

# Exact 14 top-level tabs from org.nesvilab.fragpipe.Fragpipe.createTabs() in FragPipe v25.0
FRAGPIPE_TABS: list[dict[str, str]] = [
    {
        "id": "config",
        "title": "Config",
        "description": (
            "Bundled v25.0 engines (MSFragger, diaTracer, FragCast,"
            " IonQuant, FragDIA, FragNovo) and container health"
        ),
    },
    {
        "id": "workflow",
        "title": "Workflow",
        "description": (
            "74 official v25.0 workflow presets, compute resources, and LC-MS manifest table"
        ),
    },
    {
        "id": "dia-pseudo-ms2",
        "title": "DIA Pseudo MS2",
        "description": (
            "DIA-Umpire SE 2.4.0 and automatic diaTracer 3.1.5"
            " Rust pseudo-MS2 extraction for Bruker .d DIA files"
        ),
    },
    {
        "id": "database",
        "title": "Database",
        "description": (
            "FASTA database, local upload & UniProt downloader"
            " (+ Philosopher contam_ & rev_ decoys), and FragMeta"
        ),
    },
    {
        "id": "msfragger",
        "title": "MSFragger",
        "description": (
            "MSFragger 4.5 tolerances, precursor m/z range, 23 enzymes"
            " (+ HTA), modifications, mass offsets, and FragDbSplitter"
        ),
    },
    {
        "id": "validation",
        "title": "Validation",
        "description": (
            "MSBooster 1.18 (FragCast/Koina), Percolator / PeptideProphet,"
            " PTMProphet-rs, ProteinProphet, and Philosopher 5.2 FDR"
        ),
    },
    {
        "id": "denovo",
        "title": "De Novo",
        "description": (
            "FragNovo 0.10 CPU de novo peptide sequencing, 6 pretrained"
            " models, LoRA fine-tuning, and psm.tsv integration"
        ),
    },
    {
        "id": "glyco",
        "title": "Glyco",
        "description": (
            "GlycoShepherd 0.3.3 glycan composition & FDR, 144"
            " human N-glycan DB, O-Pair 1.2.1, and MBG 0.4.0"
        ),
    },
    {
        "id": "library-builder",
        "title": "Library Builder",
        "description": (
            "Empirical Library (FragSpecLib), Transfer Learning"
            " (FragCast), and Predicted Library (FragCast Parquet)"
        ),
    },
    {
        "id": "quant",
        "title": "Quant",
        "description": (
            "Single-step quantification: DDA MS1 (IonQuant 1.17.3), DDA Isobaric"
            " (TMT-Integrator 6.4.2 + Hyperplexing), or DIA (FragDIA / DIA-NN)"
        ),
    },
    {
        "id": "skyline",
        "title": "Skyline",
        "description": "Skyline targeted/DIA document generation and FragReporter reports",
    },
    {
        "id": "special-reports",
        "title": "Special Reports",
        "description": (
            "Glyco (GlycoReporter 0.3.2), FPOP (FPOP-Reporter"
            " 0.3.1), and Open Search (PTM-Shepherd 3.2.1)"
        ),
    },
    {
        "id": "run",
        "title": "Run",
        "description": (
            "Workdir, generated .workflow/.fp-manifest/CLI preview,"
            " --resume, FragViz annotations, Run Queue, and local outputs"
        ),
    },
    {
        "id": "downstream",
        "title": "Downstream",
        "description": (
            "SAINTexpress interactomics, FragViz summary report &"
            " .fragviz projects, and FragPipe-Analyst / MSstats handoff"
        ),
    },
]

# Exact reagent definitions ported from QuantLabel.java (v25.0, including hyperplexing probes)
QUANT_LABELS: dict[str, dict[str, Any]] = {
    "TMT-0": {
        "type": "TMT",
        "mass": 224.152478,
        "channels": ["126"],
    },
    "TMT-2": {
        "type": "TMT",
        "mass": 225.155833,
        "channels": ["126", "127C"],
    },
    "TMT-6": {
        "type": "TMT",
        "mass": 229.162932,
        "channels": ["126", "127N", "128C", "129N", "130C", "131N"],
    },
    "TMT-10": {
        "type": "TMT",
        "mass": 229.162932,
        "channels": ["126", "127N", "127C", "128N", "128C", "129N", "129C", "130N", "130C", "131N"],
    },
    "TMT-11": {
        "type": "TMT",
        "mass": 229.162932,
        "channels": [
            "126",
            "127N",
            "127C",
            "128N",
            "128C",
            "129N",
            "129C",
            "130N",
            "130C",
            "131N",
            "131C",
        ],
    },
    "TMT-16": {
        "type": "TMT",
        "mass": 304.2071,
        "channels": [
            "126",
            "127N",
            "127C",
            "128N",
            "128C",
            "129N",
            "129C",
            "130N",
            "130C",
            "131N",
            "131C",
            "132N",
            "132C",
            "133N",
            "133C",
            "134N",
        ],
    },
    "TMT-18": {
        "type": "TMT",
        "mass": 304.2071,
        "channels": [
            "126",
            "127N",
            "127C",
            "128N",
            "128C",
            "129N",
            "129C",
            "130N",
            "130C",
            "131N",
            "131C",
            "132N",
            "132C",
            "133N",
            "133C",
            "134N",
            "134C",
            "135N",
        ],
    },
    "TMT-35": {
        "type": "TMT",
        "mass": 304.2071,
        "channels": [
            "126",
            "127N",
            "127C",
            "128N",
            "128C",
            "129N",
            "129C",
            "130N",
            "130C",
            "131N",
            "131C",
            "132N",
            "132C",
            "133N",
            "133C",
            "134N",
            "134C",
            "135N",
            "127D",
            "128ND",
            "128CD",
            "129ND",
            "129CD",
            "130ND",
            "130CD",
            "131ND",
            "131CD",
            "132ND",
            "132CD",
            "133ND",
            "133CD",
            "134ND",
            "134CD",
            "135ND",
            "135CD",
        ],
    },
    "iTRAQ-4": {
        "type": "iTRAQ",
        "mass": 144.102063,
        "channels": ["114", "115", "116", "117"],
    },
    "iTRAQ-8": {
        "type": "iTRAQ",
        "mass": 304.205360,
        "channels": ["113", "114", "115", "116", "117", "118", "119", "121"],
    },
    "iodoTMT-6": {
        "type": "TMT",
        "mass": 329.226595,
        "channels": ["126", "127", "128", "129", "130", "131"],
    },
    "sCLIP-6": {
        "type": "sCLIP",
        "mass": 481.2,
        "channels": ["300", "301N", "301C", "302N", "302O", "302C"],
    },
    "IBT-16": {
        "type": "IBT",
        "mass": 227.1,
        "channels": [
            "114",
            "115N",
            "115C",
            "116N",
            "116C",
            "117N",
            "117C",
            "118N",
            "118C",
            "119N",
            "119C",
            "120N",
            "120C",
            "121N",
            "121C",
            "122",
        ],
    },
    "DiLeu-12": {
        "type": "DiLeu",
        "mass": 145.12,
        "channels": [
            "115a",
            "115b",
            "116a",
            "116b",
            "116c",
            "117a",
            "117b",
            "117c",
            "118a",
            "118b",
            "118c",
            "118d",
        ],
    },
}

COMMON_VARIABLE_MOD_PRESETS: list[dict[str, Any]] = [
    {"name": "Oxidation (M)", "massDelta": 15.9949, "sites": "M", "maxOccurrences": 3},
    {"name": "Acetyl (Protein N-term)", "massDelta": 42.0106, "sites": "[^", "maxOccurrences": 1},
    {"name": "Phospho (STY)", "massDelta": 79.96633, "sites": "STY", "maxOccurrences": 3},
    {
        "name": "Ubiquitination / GlyGly (K)",
        "massDelta": 114.042927,
        "sites": "K",
        "maxOccurrences": 2,
    },
    {"name": "Acetyl (K)", "massDelta": 42.0106, "sites": "K", "maxOccurrences": 3},
    {"name": "Deamidation (NQ)", "massDelta": 0.984016, "sites": "NQ", "maxOccurrences": 2},
    {
        "name": "Pyro-glu from Q (Peptide N-term Q)",
        "massDelta": -17.0265,
        "sites": "nQ",
        "maxOccurrences": 1,
    },
    {
        "name": "Pyro-glu from E (Peptide N-term E)",
        "massDelta": -18.0106,
        "sites": "nE",
        "maxOccurrences": 1,
    },
    {
        "name": "TMT6/10/11 (Peptide N-term)",
        "massDelta": 229.16293,
        "sites": "n^",
        "maxOccurrences": 1,
    },
    {
        "name": "TMT16/18/35pro (Peptide N-term)",
        "massDelta": 304.20715,
        "sites": "n^",
        "maxOccurrences": 1,
    },
    {"name": "SILAC Heavy Lys8 (K)", "massDelta": 8.014199, "sites": "K", "maxOccurrences": 2},
    {"name": "SILAC Heavy Arg10 (R)", "massDelta": 10.008269, "sites": "R", "maxOccurrences": 2},
    {"name": "Citrullination (R)", "massDelta": 0.984016, "sites": "R", "maxOccurrences": 2},
    {
        "name": "N-Glycan Sequon {N[^P][ST]} (+0.9840 PNGaseF)",
        "massDelta": 0.984016,
        "sites": "{N[^P][ST]}",
        "maxOccurrences": 2,
    },
]


class ModEntry(BaseModel):
    """Represents a single MSFragger modification row (org.nesvilab.fragpipe.tools.fragger.Mod)."""

    mass_delta: float = Field(..., alias="massDelta")
    sites: str
    enabled: bool = True
    max_occurrences: int = Field(-1, alias="maxOccurrences")

    model_config = {"populate_by_name": True}


class EnzymeDef(BaseModel):
    """Enzyme cleavage definition parsed from enzyme-defs-supported.txt."""

    name: str
    cut: str
    nocuts: str
    sense: str = "C"


class EnumOption(BaseModel):
    """Display label and serialized value for a choice."""

    label: str
    value: str


class ParameterSchema(BaseModel):
    """Input type, default and options for one parameter."""

    key: str
    tab_id: str
    namespace: str
    label: str
    value_type: str  # boolean | int | float | enum | mods_table | string
    default_value: str
    options: list[EnumOption] = Field(default_factory=list[EnumOption])


class WorkflowSummary(BaseModel):
    """Preset metadata used in the workflow selector."""

    name: str
    category: str
    pinned: bool
    description: str
    saved_with_ver: str
    active_tools: list[str]
    recommended_data_type: str = "DDA"
    recommended_im_ms: bool = False


class ConfiguredParamHighlight(BaseModel):
    """Configured setting and its formatted value."""

    key: str
    label: str
    value: str
    display_value: str


class TabConfiguredGroup(BaseModel):
    """Settings shown together in the workflow summary."""

    tab_id: str
    tab_title: str
    items: list[ConfiguredParamHighlight]


def clean_workflow_description(raw: str) -> str:
    """Strip Swing/HTML tags from workflow.description while preserving readable text."""
    if not raw:
        return ""
    txt = re.sub(r"<\s*br\s*/?\s*>", " ", raw, flags=re.IGNORECASE)
    txt = re.sub(r"</\s*p\s*>", " ", txt, flags=re.IGNORECASE)
    txt = re.sub(r"<[^>]+>", "", txt)
    txt = txt.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
    return re.sub(r"\s+", " ", txt).strip()


def infer_workflow_lcms_mode(name: str, params: dict[str, str]) -> tuple[str, bool]:
    """Infer expected LC-MS Data Type (DDA, DIA, GPF-DIA, DDA+) for a v25.0 preset.

    Note: In FragPipe v25.0, Regular MS / IM-MS radio buttons were removed because Bruker `.d`
    input files automatically count as ion mobility.
    """
    low = name.lower()
    im_ms = "diapasef" in low
    if "gpfdia" in low or "gpf-dia" in low:
        dt = "GPF-DIA"
    elif "dda+" in low:
        dt = "DDA+"
    elif (
        "dia" in low
        or params.get("dia.run-dia-quant") == "true"
        or params.get("diaumpire.run-diaumpire") == "true"
    ):
        dt = "DIA"
    else:
        dt = "DDA"
    return dt, im_ms


def _unescape_java_prop(s: str) -> str:
    r"""Unescape Java java.util.Properties escape sequences (e.g. \\=, \\:, \\\\, \\n, \\t)."""
    out: list[str] = []
    i = 0
    n = len(s)
    while i < n:
        ch = s[i]
        if ch == "\\" and i + 1 < n:
            nxt = s[i + 1]
            if nxt == "t":
                out.append("\t")
                i += 2
            elif nxt == "n":
                out.append("\n")
                i += 2
            elif nxt == "r":
                out.append("\r")
                i += 2
            elif nxt == "u" and i + 5 < n:
                hex_part = s[i + 2 : i + 6]
                try:
                    out.append(chr(int(hex_part, 16)))
                    i += 6
                except ValueError:
                    out.append(nxt)
                    i += 2
            else:
                out.append(nxt)
                i += 2
        else:
            out.append(ch)
            i += 1
    # Java Properties uses a pair of UTF-16 code units for supplementary characters.
    return "".join(out).encode("utf-16-le", "surrogatepass").decode("utf-16-le", "surrogatepass")


def _escape_java_prop_value(s: str) -> str:
    """Escape a value in FragPipe / java.util.Properties format."""
    res: list[str] = []
    for idx, ch in enumerate(s):
        if ch == "\\":
            res.append("\\\\")
        elif ch == "\t":
            res.append("\\t")
        elif ch == "\n":
            res.append("\\n")
        elif ch == "\r":
            res.append("\\r")
        elif ch in ("=", ":", "#", "!"):
            res.append(f"\\{ch}")
        elif idx == 0 and ch == " ":
            res.append("\\ ")
        elif not ch.isascii():
            units = ch.encode("utf-16-be", "surrogatepass").hex().upper()
            res.extend("\\u" + units[i : i + 4] for i in range(0, len(units), 4))
        else:
            res.append(ch)
    return "".join(res)


def _logical_lines(content: str) -> list[str]:
    logical_lines: list[str] = []
    buf = ""
    continuing = False
    for raw_line in content.splitlines():
        line = raw_line.lstrip() if continuing else raw_line.strip()
        if not continuing and (not line or line.startswith("#") or line.startswith("!")):
            continue
        bs_count = len(line) - len(line.rstrip("\\"))
        if bs_count % 2 == 1:
            buf += line[:-1]
            continuing = True
        else:
            buf += line
            logical_lines.append(buf)
            buf = ""
            continuing = False
    if buf:
        logical_lines.append(buf)

    return logical_lines


def parse_workflow_text(content: str) -> dict[str, str]:
    """Parse FragPipe properties, including escaped separators and continued values."""
    props: dict[str, str] = {}
    for entry in _logical_lines(content):
        sep_idx = -1
        escaped = False
        for i, ch in enumerate(entry):
            if escaped:
                escaped = False
                continue
            if ch == "\\":
                escaped = True
                continue
            if ch in ("=", ":"):
                sep_idx = i
                break
        if sep_idx == -1:
            continue
        raw_key = entry[:sep_idx].strip()
        raw_val = entry[sep_idx + 1 :].lstrip()
        key = _unescape_java_prop(raw_key)
        val = _unescape_java_prop(raw_val)
        props[key] = val
    return props


def filter_props_for_workflow(key: str) -> bool:
    """Exact port of FragPipe v25.0 TabWorkflow.filterPropsForWorkflow(String)."""
    k = key.lower()
    if "do-not-cache" in k and "workflow-option" not in k:
        return False
    return not (
        k == "workdir"
        or k.endswith(".ram")
        or k.endswith(".threads")
        or k.startswith("fragpipe-config.")
        or k == "diann.executable-path"
    )


def migrate_legacy_workflow_dict(parsed: dict[str, str]) -> dict[str, str]:
    """Strip retired FragPipe <=24.0 keys when importing older user .workflow files."""
    cleaned: dict[str, str] = {}
    for k, v in parsed.items():
        if k in LEGACY_V24_DROPPED_KEYS:
            continue
        if any(k.startswith(pfx) for pfx in LEGACY_V24_DROPPED_PREFIXES):
            continue
        cleaned[k] = v
    return cleaned


def normalize_gui_invariants(params: dict[str, Any]) -> dict[str, str]:
    """Apply the desktop rules for linked options and exclusive selections."""
    out: dict[str, str] = {}
    for k, v in params.items():
        if k in LEGACY_V24_DROPPED_KEYS or any(
            k.startswith(pfx) for pfx in LEGACY_V24_DROPPED_PREFIXES
        ):
            continue
        if v is None:
            out[k] = ""
        elif isinstance(v, bool):
            out[k] = "true" if v else "false"
        else:
            out[k] = str(v)

    # 1. PSMValidation ButtonGroup + FragpipeRun.java:230-245 MSFragger output_format invariant
    _normalize_validation(out)
    _normalize_quantitation(out)
    return out


def _normalize_validation(out: dict[str, str]) -> None:
    if (
        out.get("run-validation-tab", "true") == "true"
        and out.get("run-psm-validation", "true") == "true"
    ):
        if out.get("percolator.run-percolator") == "true":
            out["peptide-prophet.run-peptide-prophet"] = "false"
            fmt = out.get("msfragger.output_format", "pepXML_pin")
            fmt_low = fmt.lower()
            if "pin" not in fmt_low or "pepxml" not in fmt_low:
                out["msfragger.output_format"] = (
                    "tsv_pepXML_pin" if "tsv" in fmt_low else "pepXML_pin"
                )
        elif out.get("peptide-prophet.run-peptide-prophet") == "true":
            out["percolator.run-percolator"] = "false"
            fmt = out.get("msfragger.output_format", "pepXML")
            fmt_low = fmt.lower()
            if "pepxml" not in fmt_low:
                out["msfragger.output_format"] = "tsv_pepXML" if "tsv" in fmt_low else "pepXML_pin"


# TabQuant.keepMostSpecific gives later steps priority in saved session settings.
QUANT_STEPS = (
    "quantitation.run-label-free-quant",
    "tmtintegrator.run-tmtintegrator",
    "dia.run-dia-quant",
)


def _normalize_quantitation(out: dict[str, str]) -> None:
    active_quants = [qk for qk in QUANT_STEPS if out.get(qk) == "true"]
    if len(active_quants) > 1:
        kept = active_quants[-1]
        for qk in active_quants:
            if qk != kept:
                out[qk] = "false"

    # 3. DiaQuantification.java ButtonGroup (FragDIA vs DIA-NN mutually exclusive radios)
    if "fragdia.run-fragdia" in out or "diann.run-diann" in out:
        if out.get("diann.run-diann") == "true" and out.get("fragdia.run-fragdia") != "true":
            out["fragdia.run-fragdia"] = "false"
            out["diann.run-diann"] = "true"
        elif out.get("diann.run-diann") == "true" and out.get("fragdia.run-fragdia") == "true":
            # Default to FragDIA if both accidentally set
            out["fragdia.run-fragdia"] = "true"
            out["diann.run-diann"] = "false"
        elif out.get("fragdia.run-fragdia") != "true" and out.get("diann.run-diann") != "true":
            out["fragdia.run-fragdia"] = "true"
            out["diann.run-diann"] = "false"

    # 4. QuantPanelLabelfree.java ButtonGroup (LFQ vs Labeling)
    if out.get("ionquant.use-lfq") == "true" and out.get("ionquant.use-labeling") == "true":
        out["ionquant.use-lfq"] = "false"


def serialize_workflow_text(
    params: dict[str, Any],
    workflow_name: str = "Custom",
    sort_keys: bool = True,
    apply_gui_filter: bool = True,
) -> str:
    """Serialize parameters into an authentic FragPipe v25.0 .workflow file."""
    lines = [f"# Workflow: {workflow_name}", ""]
    filtered = [
        (k, v) for k, v in params.items() if (not apply_gui_filter or filter_props_for_workflow(k))
    ]
    items = sorted(filtered, key=lambda kv: kv[0]) if sort_keys else filtered
    for key, raw_val in items:
        if raw_val is None:
            val_str = ""
        elif isinstance(raw_val, bool):
            val_str = "true" if raw_val else "false"
        else:
            val_str = str(raw_val)
        lines.append(f"{key}={_escape_java_prop_value(val_str)}")
    return "\n".join(lines) + "\n"


def _format_float_mod(val: float) -> str:
    """Write the shortest decimal that round-trips the Swing table's single precision mass."""
    mass = c_float(val).value
    for digits in range(7):
        candidate = round(mass, digits)
        if c_float(candidate).value == mass:
            return str(candidate)
    return str(round(val, 6))


def parse_mods_table(raw_value: str) -> list[ModEntry]:
    """Parse msfragger.table.var-mods or msfragger.table.fix-mods into structured ModEntry rows."""
    if not raw_value or not raw_value.strip():
        return []
    columns = 4
    entries: list[ModEntry] = []
    for part in raw_value.split(";"):
        token = part.strip()
        if not token:
            continue
        pieces = token.split(",")
        if len(pieces) != columns:
            continue
        try:
            mass_delta = float(pieces[0].strip())
            sites = pieces[1]
            enabled = pieces[2].strip().lower() == "true"
            max_occ = int(pieces[3].strip())
            entries.append(
                ModEntry(
                    massDelta=mass_delta,
                    sites=sites,
                    enabled=enabled,
                    maxOccurrences=max_occ,
                )
            )
        except ValueError:
            continue
    return entries


def serialize_mods_table(mods: list[ModEntry]) -> str:
    """Serialize ModEntry rows back to FragPipe's exact '; '-delimited table string."""
    parts: list[str] = []
    for m in mods:
        enabled_str = "true" if m.enabled else "false"
        parts.append(
            f"{_format_float_mod(m.mass_delta)},{m.sites},{enabled_str},{m.max_occurrences}"
        )
    return "; ".join(parts)


def load_enzymes() -> list[EnzymeDef]:
    """Parse enzyme-defs-supported.txt from FragPipe-GUI (23 enzymes in v25.0 incl. HTA)."""
    if not ENZYME_DEFS_PATH.exists():
        return []
    enzymes: list[EnzymeDef] = []
    pattern = re.compile(
        r"^([^:]+?)\s*:\s*cut\(([^)]*)\)(?:\s+nocuts\(([^)]*)\))?\s+sense\(([^)]+)\)"
    )
    for raw in ENZYME_DEFS_PATH.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        m = pattern.match(line)
        if m:
            enzymes.append(
                EnzymeDef(
                    name=m.group(1).strip(),
                    cut=m.group(2).strip(),
                    nocuts=(m.group(3) or "").strip(),
                    sense=m.group(4).strip(),
                )
            )
    return enzymes


def load_ui_translations() -> dict[str, list[EnumOption]]:
    """Parse ui.translations mapping parameter keys to dropdown options."""
    mapping: dict[str, list[EnumOption]] = {}
    seen_values: dict[str, set[str]] = {}
    if not UI_TRANSLATIONS_PATH.exists():
        return mapping
    for raw in UI_TRANSLATIONS_PATH.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "::" not in line or "<=>" not in line:
            continue
        key_part, rest = line.split("::", 1)
        label_part, val_part = rest.split("<=>", 1)
        key = key_part.strip()
        label = label_part.strip()
        val = val_part.strip()
        if key == "tmtintegrator.channel_num" and label in ("develop", "develop2"):
            continue
        stored_val = label if key == "tmtintegrator.channel_num" else val
        if key not in mapping:
            mapping[key] = []
            seen_values[key] = set()
        if stored_val not in seen_values[key]:
            seen_values[key].add(stored_val)
            mapping[key].append(EnumOption(label=label, value=stored_val))
    return mapping


_CATEGORIES = [
    (("glyco",), "Glycoproteomics (GlycoShepherd / O-Pair)"),
    (("tmt", "itraq"), "Isobaric (TMT / iTRAQ / Hyperplex)"),
    (("dia", "gpf"), "DIA (FragDIA / FragCast / EmpLib & PredLib)"),
    (("hla", "nonspecific", "denovo"), "Immunopeptidomics / De Novo / Nonspecific"),
    (("chemprot", "fpop", "abpp", "hip-frag"), "Chemical Proteomics (ABPP / FPOP / HiP-Frag)"),
    (("silac",), "SILAC / MS1 Labeling"),
    (
        ("open", "offset", "labile", "diagnostic", "phospho", "ubiq", "citrullin"),
        "PTMs / Open & Offset Search",
    ),
]


def categorize_workflow(name: str) -> str:
    """Match the first category in the preset selector's priority order."""
    low = name.lower()
    for keywords, category in _CATEGORIES:
        if any(word in low for word in keywords):
            return category
    return "Standard DDA & LFQ"


_ANALYSIS_TOOLS = [
    ("fragnovo.run-fragnovo", "FragNovo"),
    ("glycoshepherd.run-glycoshepherd", "GlycoShepherd"),
    ("opair.run-opair", "O-Pair"),
    ("mbg.run-mbg", "MBG"),
    ("speclibgen.run-speclibgen", "FragSpecLib (EmpLib)"),
    ("transfer-learning.run-transfer-learning", "FragCast (Transfer Learning)"),
    ("pred-spec-lib.run-pred-spec-lib", "FragCast (PredLib)"),
    ("quantitation.run-label-free-quant", "IonQuant"),
    ("tmtintegrator.run-tmtintegrator", "TMT-Integrator"),
]
_REPORT_TOOLS = [
    ("skyline.run-skyline", "Skyline"),
    ("glycoreporter.run-glycoreporter", "GlycoReporter"),
    ("fpopreporter.run-fpopreporter", "FPOP-Reporter"),
    ("ptmshepherd.run-shepherd", "PTM-Shepherd"),
    ("saintexpress.run-saint-express", "SAINTexpress"),
]


def _validation_tools(params: dict[str, str]) -> list[str]:
    tools: list[str] = []
    if params.get("run-validation-tab", "true") == "true":
        if params.get("msbooster.run-msbooster") == "true":
            model_type = params.get("msbooster.model", "FragCast")
            tools.append(f"MSBooster ({model_type})")
        if params.get("run-psm-validation", "true") == "true":
            if params.get("percolator.run-percolator") == "true":
                tools.append("Percolator")
            elif params.get("peptide-prophet.run-peptide-prophet") == "true":
                tools.append("PeptideProphet")
        if params.get("ptmprophet-rs.run-ptmprophet-rs") == "true":
            tools.append("PTMProphet-rs")
        if params.get("protein-prophet.run-protein-prophet") == "true":
            tools.append("ProteinProphet")
        if params.get("phi-report.run-report") == "true":
            tools.append("Philosopher")
    return tools


def detect_active_tools(params: dict[str, str]) -> list[str]:
    """Inspect a FragPipe v25.0 .workflow dict and return the ordered pipeline of enabled tools."""
    tools: list[str] = []
    if params.get("diaumpire.run-diaumpire") == "true":
        tools.append("DIA-Umpire")
    if params.get("fragmeta.run-fragmeta") == "true":
        tools.append("FragMeta")
    if params.get("msfragger.run-msfragger") == "true":
        try:
            slices = int(params.get("msfragger.misc.slice-db", "1") or "1")
        except ValueError:
            slices = 1
        tools.append("MSFragger + FragDbSplitter" if slices > 1 else "MSFragger")
    tools.extend(_validation_tools(params))
    tools.extend(tool for key, tool in _ANALYSIS_TOOLS if params.get(key) == "true")
    if params.get("dia.run-dia-quant") == "true":
        if params.get("diann.run-diann") == "true":
            tools.append("DIA-NN + FragReporter")
        else:
            tools.append("FragDIA")
    tools.extend(tool for key, tool in _REPORT_TOOLS if params.get(key) == "true")
    tools.append("FragViz Report")
    return tools


_NAMESPACE_TABS = {
    "diaumpire": "dia-pseudo-ms2",
    "diatracer": "dia-pseudo-ms2",
    "database": "database",
    "fragmeta": "database",
    "msfragger": "msfragger",
    "msbooster": "validation",
    "percolator": "validation",
    "peptide-prophet": "validation",
    "ptmprophet-rs": "validation",
    "protein-prophet": "validation",
    "phi-report": "validation",
    "fragnovo": "denovo",
    "glyco": "glyco",
    "glycoshepherd": "glyco",
    "opair": "glyco",
    "mbg": "glyco",
    "speclibgen": "library-builder",
    "transfer-learning": "library-builder",
    "pred-spec-lib": "library-builder",
    "ionquant": "quant",
    "quantitation": "quant",
    "tmtintegrator": "quant",
    "dia": "quant",
    "fragdia": "quant",
    "diann": "quant",
    "skyline": "skyline",
    "glycoreporter": "special-reports",
    "fpopreporter": "special-reports",
    "ptmshepherd": "special-reports",
    "tab-run": "run",
    "saintexpress": "downstream",
}


def map_key_to_tab(key: str) -> str:
    """Find the tab that owns a workflow parameter."""
    if key in ("run-validation-tab", "run-psm-validation"):
        return "validation"
    if key == "workdir":
        return "run"
    namespace, _, _ = key.partition(".")
    return _NAMESPACE_TABS.get(namespace, "workflow")


def _humanize_key(key: str) -> str:
    tail = key.split(".", 1)[1] if "." in key else key
    tail = tail.replace("misc.fragger.", "")
    tail = tail.replace("_", " ").replace("-", " ").replace(".", " / ")
    return tail[:1].upper() + tail[1:]


def _order_builtin_workflow_names(names: list[str]) -> list[str]:
    """Port of FragPipe v25.0 TabWorkflow.orderBuiltInWorkflows(Collection<String>)."""
    upstream_pinned = [
        "Basic-Search",
        "Open",
        "Mass-Offset-CommonPTMs",
        "LFQ-MBR",
        "DIA-EmpLib",
    ]
    order = [p for p in upstream_pinned if p in names]
    order.extend(sorted(n for n in names if n not in upstream_pinned))

    def move_before(item: str, anchor: str) -> None:
        if item != anchor and item in order and anchor in order:
            order.remove(item)
            order.insert(order.index(anchor), item)

    def move_after(item: str, anchor: str) -> None:
        if item != anchor and item in order and anchor in order:
            order.remove(item)
            order.insert(order.index(anchor) + 1, item)

    def move_after_last(item: str, prefix: str) -> None:
        if item not in order:
            return
        at = order.index(item)
        last = -1
        for idx, cand in enumerate(order):
            if idx != at and cand.startswith(prefix):
                last = idx
        if last >= 0:
            order.pop(at)
            order.insert(last if at < last else last + 1, item)

    move_before("DIA-PredLib", "DIA-EmpLib")
    move_after("DIA-TL-PredLib_Phospho", "DIA-EmpLib_Phospho")
    move_after_last("MultiplexedDIA-EmpLib", "DIA-")
    move_after_last("MultiplexedDIA-TL-PredLib", "MultiplexedDIA-")
    return order


_OPTIONAL_NAMESPACES = {
    "diaumpire.run-diaumpire": "diaumpire.",
    "fragmeta.run-fragmeta": "fragmeta.",
    "fragnovo.run-fragnovo": "fragnovo.",
    "glycoshepherd.run-glycoshepherd": "glycoshepherd.",
    "opair.run-opair": "opair.",
    "mbg.run-mbg": "mbg.",
    "speclibgen.run-speclibgen": "speclibgen.",
    "transfer-learning.run-transfer-learning": "transfer-learning.",
    "pred-spec-lib.run-pred-spec-lib": "pred-spec-lib.",
    "quantitation.run-label-free-quant": "ionquant.",
    "tmtintegrator.run-tmtintegrator": "tmtintegrator.",
    "skyline.run-skyline": "skyline.",
    "glycoreporter.run-glycoreporter": "glycoreporter.",
    "fpopreporter.run-fpopreporter": "fpopreporter.",
    "ptmshepherd.run-shepherd": "ptmshepherd.",
    "saintexpress.run-saint-express": "saintexpress.",
}


def _inactive_prefixes(params: dict[str, str]) -> tuple[str, ...]:
    inactive_prefixes = [
        prefix for key, prefix in _OPTIONAL_NAMESPACES.items() if params.get(key) != "true"
    ]
    if params.get("dia.run-dia-quant") != "true":
        inactive_prefixes.extend(["fragdia.", "diann."])
    elif params.get("diann.run-diann") == "true":
        inactive_prefixes.append("fragdia.")
    else:
        inactive_prefixes.append("diann.")
    return tuple(inactive_prefixes)


@dataclass
class WorkflowCatalog:
    """In-memory index of all 74 official FragPipe v25.0 workflows and full 497+ key schema."""

    workflows: dict[str, dict[str, str]] = field(default_factory=dict[str, dict[str, str]])
    summaries: list[WorkflowSummary] = field(default_factory=list[WorkflowSummary])
    enzymes: list[EnzymeDef] = field(default_factory=list[EnzymeDef])
    ui_translations: dict[str, list[EnumOption]] = field(
        default_factory=dict[str, list[EnumOption]]
    )
    schema: list[ParameterSchema] = field(default_factory=list[ParameterSchema])

    @classmethod
    def load(cls) -> WorkflowCatalog:
        """Read built-in presets and index their parameters."""
        enzymes = load_enzymes()
        by_name = {enzyme.name: enzyme for enzyme in enzymes}
        ui_trans = load_ui_translations()
        workflows: dict[str, dict[str, str]] = {}
        observed_values: dict[str, set[str]] = {}

        for path in sorted(WORKFLOWS_DIR.glob("*.workflow")):
            name = path.stem
            parsed = parse_workflow_text(path.read_text(encoding="utf-8", errors="replace"))
            # Swing applies the preset's dropdown listeners before saving the form.
            # Keep explicit cleavage sites and user-edited exports independent.
            for slot in (1, 2):
                choice = parsed.get(f"msfragger.misc.fragger.enzyme-dropdown-{slot}", "")
                if enzyme := by_name.get(choice):
                    parsed[f"msfragger.search_enzyme_name_{slot}"] = enzyme.name
                    parsed[f"msfragger.search_enzyme_nocut_{slot}"] = enzyme.nocuts
                    parsed[f"msfragger.search_enzyme_sense_{slot}"] = enzyme.sense
            if parsed.get("percolator.run-percolator") == "true":
                parsed["msfragger.output_format"] = "pepXML_pin"
            parsed["workflow.saved-with-ver"] = "25.0"
            parsed.setdefault("database.db-path", "")
            parsed.setdefault("workflow.ram", "0")
            parsed.setdefault("workflow.threads", "16")
            workflows[name] = parsed
            for k, v in parsed.items():
                observed_values.setdefault(k, set()).add(v)

        ordered_names = _order_builtin_workflow_names(list(workflows.keys()))
        pinned_set = set(PINNED_WORKFLOWS)

        summaries: list[WorkflowSummary] = []
        for name in ordered_names:
            p = workflows[name]
            rec_dt, rec_im = infer_workflow_lcms_mode(name, p)
            summaries.append(
                WorkflowSummary(
                    name=name,
                    category=categorize_workflow(name),
                    pinned=name in pinned_set,
                    description=clean_workflow_description(p.get("workflow.description", "")),
                    saved_with_ver=p.get("workflow.saved-with-ver", "25.0"),
                    active_tools=detect_active_tools(p),
                    recommended_data_type=rec_dt,
                    recommended_im_ms=rec_im,
                )
            )

        schema = _build_schema(workflows, enzymes, observed_values, ui_trans)

        return cls(
            workflows=workflows,
            summaries=summaries,
            enzymes=enzymes,
            ui_translations=ui_trans,
            schema=schema,
        )

    def format_param_display(self, key: str, val: str) -> str:
        """Format workflow values with UI translations and modification tables."""
        if key in ("msfragger.table.var-mods", "msfragger.table.fix-mods"):
            mods = [m for m in parse_mods_table(val) if m.enabled and m.mass_delta != 0.0]
            if not mods:
                return "None enabled"
            return ", ".join(
                (
                    f"{m.sites.strip()} ({'+' if m.mass_delta > 0 else ''}"
                    f"{_format_float_mod(m.mass_delta)})"
                )
                for m in mods
            )
        if key in self.ui_translations:
            for opt in self.ui_translations[key]:
                if opt.value == val:
                    return opt.label if opt.label == val else f"{opt.label} ({val})"
        return val if val != "" else "(empty)"

    def summarize_configured_groups(self, params: dict[str, str]) -> list[TabConfiguredGroup]:
        """Group essential and non-default settings by tab."""
        baseline = self.workflows.get("Basic-Search", {})
        tab_title_map = {t["id"]: t["title"] for t in FRAGPIPE_TABS}
        tab_order = {t["id"]: idx for idx, t in enumerate(FRAGPIPE_TABS)}

        essential_keys = {
            "msfragger.precursor_mass_lower",
            "msfragger.precursor_mass_upper",
            "msfragger.precursor_mass_units",
            "msfragger.fragment_mass_tolerance",
            "msfragger.fragment_mass_units",
            "msfragger.search_enzyme_name_1",
            "msfragger.num_enzyme_termini",
            "msfragger.isotope_error",
            "msfragger.table.fix-mods",
            "msfragger.table.var-mods",
            "msbooster.run-msbooster",
            "msbooster.model",
            "percolator.run-percolator",
            "peptide-prophet.run-peptide-prophet",
            "ptmprophet-rs.run-ptmprophet-rs",
            "phi-report.filter",
            "ionquant.mbr",
            "ionquant.maxlfq",
            "ionquant.normalization",
            "fragdia.two-pass",
            "fragdia.intensity-mode",
            "fragdia.global-protein-q",
        }

        inactive_prefixes = _inactive_prefixes(params)
        grouped: dict[str, list[ConfiguredParamHighlight]] = {}
        schema_by_key = {s.key: s for s in self.schema}

        for key in sorted(params.keys()):
            if key.startswith(
                (
                    "workflow.saved-with-ver",
                    "workflow.description",
                    "database.db-path",
                    "workflow.ram",
                    "workflow.threads",
                )
            ):
                continue
            if key.startswith(inactive_prefixes):
                continue

            val = params.get(key, "")
            base_val = baseline.get(key, "")
            is_run_toggle = ".run-" in key or key.startswith("run-")
            if (
                key not in essential_keys
                and val == base_val
                and not (is_run_toggle and val == "true")
            ):
                continue

            tab_id = map_key_to_tab(key)
            label = schema_by_key[key].label if key in schema_by_key else _humanize_key(key)
            grouped.setdefault(tab_id, []).append(
                ConfiguredParamHighlight(
                    key=key,
                    label=label,
                    value=val,
                    display_value=self.format_param_display(key, val),
                )
            )

        result: list[TabConfiguredGroup] = []
        for tab_id in sorted(grouped.keys(), key=lambda t: tab_order.get(t, 99)):
            result.append(
                TabConfiguredGroup(
                    tab_id=tab_id,
                    tab_title=tab_title_map.get(tab_id, tab_id),
                    items=grouped[tab_id],
                )
            )
        return result


def _build_schema(
    workflows: dict[str, dict[str, str]],
    enzymes: list[EnzymeDef],
    observed_values: dict[str, set[str]],
    ui_trans: dict[str, list[EnumOption]],
) -> list[ParameterSchema]:
    default_wf = workflows["LFQ-MBR"]
    enzyme_options = [EnumOption(label=e.name, value=e.name) for e in enzymes]
    schema: list[ParameterSchema] = []

    for key in sorted(observed_values.keys()):
        vals = observed_values[key]
        non_empty = {v for v in vals if v != ""}
        namespace = key.split(".")[0] if "." in key else "general"
        tab_id = map_key_to_tab(key)
        default_val = default_wf.get(key, next(iter(vals), ""))
        options: list[EnumOption] = []

        if key in ("msfragger.table.var-mods", "msfragger.table.fix-mods"):
            vtype = "mods_table"
        elif key in (
            "msfragger.search_enzyme_name_1",
            "msfragger.search_enzyme_name_2",
            "msfragger.misc.fragger.enzyme-dropdown-1",
            "msfragger.misc.fragger.enzyme-dropdown-2",
        ):
            vtype = "enum"
            options = enzyme_options
        elif key in ui_trans:
            vtype = "enum"
            options = ui_trans[key]
        elif non_empty and non_empty <= {"true", "false"}:
            vtype = "boolean"
        elif non_empty and all(re.fullmatch(r"-?\d+", v) for v in non_empty):
            vtype = "int"
        elif non_empty and all(re.fullmatch(r"-?\d+(?:\.\d+)?", v) for v in non_empty):
            vtype = "float"
        else:
            vtype = "string"

        schema.append(
            ParameterSchema(
                key=key,
                tab_id=tab_id,
                namespace=namespace,
                label=_humanize_key(key),
                value_type=vtype,
                default_value=default_val,
                options=options,
            )
        )

    return schema


CATALOG = WorkflowCatalog.load()
