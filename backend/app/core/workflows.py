"""FragPipe v24.0 .workflow parser, serializer, modification codec, and schema catalog.

Reverse-engineered directly from Nesvilab/FragPipe:
- org.nesvilab.fragpipe.Fragpipe (17 GUI tabs)
- org.nesvilab.fragpipe.tabs.TabWorkflow (78 built-in .workflow presets)
- org.nesvilab.fragpipe.tools.fragger.Mod (fix-mods and var-mods table codec)
- org.nesvilab.fragpipe.tools.fragger.EnzymeProvider (enzyme-defs-supported.txt)
- org.nesvilab.fragpipe.tools.tmtintegrator.QuantLabel (TMT / iTRAQ channels)
- org.nesvilab.fragpipe/ui.translations (GUI dropdown <-> .workflow value mappings)
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
WORKFLOWS_DIR = DATA_DIR / "workflows"
UI_TRANSLATIONS_PATH = DATA_DIR / "ui.translations"
ENZYME_DEFS_PATH = DATA_DIR / "enzyme-defs-supported.txt"

PINNED_WORKFLOWS: list[str] = [
    "LFQ-MBR",
    "Basic-Search",
    "DIA_SpecLib_Quant",
    "TMT16",
    "TMT10",
    "Open",
    "Open-quickscan",
    "Mass-Offset-CommonPTMs",
    "LFQ-phospho",
    "DIA_SpecLib_Quant_diaPASEF",
]

# Exact 17 tabs from org.nesvilab.fragpipe.Fragpipe.createTabs()
FRAGPIPE_TABS: list[dict[str, str]] = [
    {"id": "config", "title": "Config", "description": "Backend tool versions, Docker worker health, and license status"},
    {"id": "workflow", "title": "Workflow", "description": "Workflow preset loader, global compute resources, and LC-MS manifest table"},
    {"id": "dia-pseudo-ms2", "title": "DIA Pseudo MS2", "description": "DIA-Umpire SE and diaTracer pseudo-MS2 extraction"},
    {"id": "database", "title": "Database", "description": "FASTA protein sequence database, decoy prefix, and metaproteomics"},
    {"id": "msfragger", "title": "MSFragger", "description": "Peptide search engine tolerances, digestion enzymes, modifications, and mass offsets"},
    {"id": "validation", "title": "Validation", "description": "Crystal-C, MSBooster, Percolator / PeptideProphet, PTMProphet, ProteinProphet, and Philosopher FDR"},
    {"id": "ptms", "title": "PTMs", "description": "PTM-Shepherd open-search modification profiling, localization, and diagnostic ion mining"},
    {"id": "glyco", "title": "Glyco", "description": "N/O-glycan databases, PTM-Shepherd glycan assignment, O-Pair, and MBG"},
    {"id": "quant-ms1", "title": "Quant (MS1)", "description": "IonQuant MS1 label-free quantification (LFQ), match-between-runs (MBR), SILAC, and FreeQuant"},
    {"id": "quant-isobaric", "title": "Quant (Isobaric)", "description": "TMT-Integrator multiplexed TMT/iTRAQ quantification and channel sample annotations"},
    {"id": "speclib", "title": "Spec Lib", "description": "EasyPQP spectral library generation and RT/IM calibration"},
    {"id": "transfer-learning", "title": "Transfer Learning", "description": "Fine-tuned RT, MS2, and IM deep-learning prediction models"},
    {"id": "quant-dia", "title": "Quant (DIA)", "description": "DIA-NN library-based and library-free DIA quantification (QuantUMS)"},
    {"id": "skyline", "title": "Skyline", "description": "Skyline targeted/DIA document generation"},
    {"id": "run", "title": "Run", "description": "Output directory, generated workflow/manifest/CLI inspector, live execution console, and B-Fabric LIMS staging"},
    {"id": "batch", "title": "Batch", "description": "Submitted job queue, execution history, and B-Fabric workunits"},
    {"id": "downstream", "title": "Downstream", "description": "SAINTexpress interactomics, FPOP quantification, and FragPipe-Analyst / MSstats handoff"},
]

# Exact reagent definitions ported from QuantLabel.java
QUANT_LABELS: dict[str, dict[str, Any]] = {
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
        "channels": ["126", "127N", "127C", "128N", "128C", "129N", "129C", "130N", "130C", "131N", "131C"],
    },
    "TMT-16": {
        "type": "TMT",
        "mass": 304.2071,
        "channels": [
            "126", "127N", "127C", "128N", "128C", "129N", "129C", "130N",
            "130C", "131N", "131C", "132N", "132C", "133N", "133C", "134N",
        ],
    },
    "TMT-18": {
        "type": "TMT",
        "mass": 304.2071,
        "channels": [
            "126", "127N", "127C", "128N", "128C", "129N", "129C", "130N", "130C",
            "131N", "131C", "132N", "132C", "133N", "133C", "134N", "134C", "135N",
        ],
    },
    "TMT-35": {
        "type": "TMT",
        "mass": 304.2071,
        "channels": [
            "126", "127N", "127C", "128N", "128C", "129N", "129C", "130N", "130C",
            "131N", "131C", "132N", "132C", "133N", "133C", "134N", "134C", "135N",
            "127D", "128ND", "128CD", "129ND", "129CD", "130ND", "130CD", "131ND",
            "131CD", "132ND", "132CD", "133ND", "133CD", "134ND", "134CD", "135ND", "135CD",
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
    "DiLeu-12": {
        "type": "DiLeu",
        "mass": 145.12,
        "channels": ["115a", "115b", "116a", "116b", "116c", "117a", "117b", "117c", "118a", "118b", "118c", "118d"],
    },
}

COMMON_VARIABLE_MOD_PRESETS: list[dict[str, Any]] = [
    {"name": "Oxidation (M)", "massDelta": 15.9949, "sites": "M", "maxOccurrences": 3},
    {"name": "Acetyl (Protein N-term)", "massDelta": 42.0106, "sites": "[^", "maxOccurrences": 1},
    {"name": "Phospho (STY)", "massDelta": 79.96633, "sites": "STY", "maxOccurrences": 3},
    {"name": "Ubiquitination / GlyGly (K)", "massDelta": 114.042927, "sites": "K", "maxOccurrences": 2},
    {"name": "Acetyl (K)", "massDelta": 42.0106, "sites": "K", "maxOccurrences": 3},
    {"name": "Deamidation (NQ)", "massDelta": 0.984016, "sites": "NQ", "maxOccurrences": 2},
    {"name": "Pyro-glu from Q (Peptide N-term Q)", "massDelta": -17.0265, "sites": "nQ", "maxOccurrences": 1},
    {"name": "Pyro-glu from E (Peptide N-term E)", "massDelta": -18.0106, "sites": "nE", "maxOccurrences": 1},
    {"name": "TMT6/10/11 (Peptide N-term)", "massDelta": 229.16293, "sites": "n^", "maxOccurrences": 1},
    {"name": "TMT16/18/35pro (Peptide N-term)", "massDelta": 304.20715, "sites": "n^", "maxOccurrences": 1},
    {"name": "SILAC Heavy Lys8 (K)", "massDelta": 8.014199, "sites": "K", "maxOccurrences": 2},
    {"name": "SILAC Heavy Arg10 (R)", "massDelta": 10.008269, "sites": "R", "maxOccurrences": 2},
    {"name": "Citrullination (R)", "massDelta": 0.984016, "sites": "R", "maxOccurrences": 2},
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
    label: str
    value: str


class ParameterSchema(BaseModel):
    key: str
    tab_id: str
    namespace: str
    label: str
    value_type: str  # boolean | int | float | enum | mods_table | string
    default_value: str
    options: list[EnumOption] = Field(default_factory=list)


class WorkflowSummary(BaseModel):
    name: str
    category: str
    pinned: bool
    description: str
    saved_with_ver: str
    active_tools: list[str]
    recommended_data_type: str = "DDA"
    recommended_im_ms: bool = False


class ConfiguredParamHighlight(BaseModel):
    key: str
    label: str
    value: str
    display_value: str


class TabConfiguredGroup(BaseModel):
    tab_id: str
    tab_title: str
    items: list[ConfiguredParamHighlight]


def clean_workflow_description(raw: str) -> str:
    """Strip legacy Swing/MS-Word HTML tags from workflow.description while preserving readable text."""
    if not raw:
        return ""
    txt = re.sub(r"<\s*br\s*/?\s*>", " ", raw, flags=re.IGNORECASE)
    txt = re.sub(r"</\s*p\s*>", " ", txt, flags=re.IGNORECASE)
    txt = re.sub(r"<[^>]+>", "", txt)
    txt = txt.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
    return re.sub(r"\s+", " ", txt).strip()


def infer_workflow_lcms_mode(name: str, params: dict[str, str]) -> tuple[str, bool]:
    """Infer expected LC-MS Data Type (DDA, DIA, GPF-DIA, DDA+) and IM-MS flag for a preset."""
    low = name.lower()
    im_ms = "diapasef" in low or params.get("workflow.input.data-type.im-ms") == "true"
    if "gpfdia" in low or "gpf-dia" in low:
        dt = "GPF-DIA"
    elif low == "wwa" or "dda+" in low:
        dt = "DDA+"
    elif (
        "dia" in low
        or params.get("diann.run-dia-nn") == "true"
        or params.get("diaumpire.run-diaumpire") == "true"
        or params.get("diatracer.run-diatracer") == "true"
    ):
        dt = "DIA"
    else:
        dt = "DDA"
    return dt, im_ms


def _unescape_java_prop(s: str) -> str:
    """Unescape Java java.util.Properties escape sequences (e.g. \\=, \\:, \\\\, \\n, \\t)."""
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
    return "".join(out)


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
        elif ch in ("=", ":"):
            res.append(f"\\{ch}")
        elif idx == 0 and ch == " ":
            res.append("\\ ")
        else:
            res.append(ch)
    return "".join(res)


def parse_workflow_text(content: str) -> dict[str, str]:
    """Parse a FragPipe .workflow (.properties) string into an ordered dict of key -> value."""
    logical_lines: list[str] = []
    buf = ""
    continuing = False
    for raw_line in content.splitlines():
        line = raw_line.lstrip() if continuing else raw_line.strip()
        if not continuing and (not line or line.startswith("#") or line.startswith("!")):
            continue
        # Count trailing backslashes to detect line continuation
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

    props: dict[str, str] = {}
    for entry in logical_lines:
        # Find first unescaped '=' or ':'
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
    """Exact port of org.nesvilab.fragpipe.tabs.TabWorkflow.filterPropsForWorkflow(String)."""
    k = key.lower()
    if "do-not-cache" in k and "workflow-option" not in k:
        return False
    if k == "workdir" or k.endswith(".ram") or k.endswith(".threads") or k.startswith("fragpipe-config."):
        return False
    return True


def normalize_gui_invariants(params: dict[str, Any]) -> dict[str, str]:
    """Enforce FragPipe Swing GUI reactive widget couplings (ButtonGroups & output_format rules)."""
    out: dict[str, str] = {}
    for k, v in params.items():
        if v is None:
            out[k] = ""
        elif isinstance(v, bool):
            out[k] = "true" if v else "false"
        else:
            out[k] = str(v)

    # 1. PSMValidation ButtonGroup + FragpipeRun.java:252-267 MSFragger output_format invariant
    if out.get("run-validation-tab", "true") == "true" and out.get("run-psm-validation", "true") == "true":
        if out.get("percolator.run-percolator") == "true":
            out["peptide-prophet.run-peptide-prophet"] = "false"
            fmt = out.get("msfragger.output_format", "pepXML_pin")
            fmt_low = fmt.lower()
            if "pin" not in fmt_low or "pepxml" not in fmt_low:
                out["msfragger.output_format"] = "tsv_pepXML_pin" if "tsv" in fmt_low else "pepXML_pin"
        elif out.get("peptide-prophet.run-peptide-prophet") == "true":
            out["percolator.run-percolator"] = "false"
            fmt = out.get("msfragger.output_format", "pepXML")
            fmt_low = fmt.lower()
            if "pepxml" not in fmt_low:
                out["msfragger.output_format"] = "tsv_pepXML" if "tsv" in fmt_low else "pepXML_pin"

    # 2. QuantPanelLabelfree.java ButtonGroups (IonQuant vs FreeQuant; LFQ vs Labeling)
    if out.get("ionquant.run-ionquant") == "true" and out.get("freequant.run-freequant") == "true":
        out["freequant.run-freequant"] = "false"
    if out.get("ionquant.use-lfq") == "true" and out.get("ionquant.use-labeling") == "true":
        out["ionquant.use-lfq"] = "false"

    return out


def serialize_workflow_text(
    params: dict[str, Any],
    workflow_name: str = "Custom",
    sort_keys: bool = True,
    apply_gui_filter: bool = True,
) -> str:
    """Serialize parameters into an authentic FragPipe v24.0 .workflow file."""
    lines = [f"# Workflow: {workflow_name}", ""]
    filtered = [
        (k, v)
        for k, v in params.items()
        if (not apply_gui_filter or filter_props_for_workflow(k))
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
    """Format modification mass delta cleanly matching Java Float.toString conventions."""
    if val == 0.0:
        return "0.0"
    formatted = f"{val:.6f}".rstrip("0")
    if formatted.endswith("."):
        formatted += "0"
    return formatted


def parse_mods_table(raw_value: str) -> list[ModEntry]:
    """Parse msfragger.table.var-mods or msfragger.table.fix-mods into structured ModEntry rows."""
    if not raw_value or not raw_value.strip():
        return []
    entries: list[ModEntry] = []
    for part in raw_value.split(";"):
        token = part.strip()
        if not token:
            continue
        pieces = token.split(",")
        if len(pieces) != 4:
            continue
        try:
            mass_delta = float(pieces[0].strip())
            sites = pieces[1]  # Keep exact spacing e.g. 'B ' in fix-mods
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
        parts.append(f"{_format_float_mod(m.mass_delta)},{m.sites},{enabled_str},{m.max_occurrences}")
    return "; ".join(parts)


def load_enzymes() -> list[EnzymeDef]:
    """Parse enzyme-defs-supported.txt from FragPipe-GUI."""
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
        # Skip internal dev-only channel sets
        if key == "tmtintegrator.channel_num" and label in ("develop", "develop2"):
            continue
        # Note: in .workflow files tmtintegrator.channel_num stores the label name (e.g. TMT-16)
        stored_val = label if key == "tmtintegrator.channel_num" else val
        if key not in mapping:
            mapping[key] = []
            seen_values[key] = set()
        if stored_val not in seen_values[key]:
            seen_values[key].add(stored_val)
            mapping[key].append(EnumOption(label=label, value=stored_val))
    return mapping


def categorize_workflow(name: str) -> str:
    """Group FragPipe's 78 presets into intuitive proteomics categories."""
    low = name.lower()
    if "glyco" in low:
        return "Glycoproteomics"
    if "tmt" in low or "itraq" in low:
        return "Isobaric (TMT / iTRAQ)"
    if "dia" in low or "gpf" in low:
        return "DIA (DIA-NN / SpecLib)"
    if "hla" in low or "nonspecific" in low:
        return "Immunopeptidomics / Nonspecific"
    if "chemprot" in low or "fpop" in low or "abpp" in low:
        return "Chemical Proteomics (ABPP / FPOP)"
    if "silac" in low:
        return "SILAC / MS1 Labeling"
    if "open" in low or "offset" in low or "labile" in low or "diagnostic" in low or "phospho" in low or "ubiq" in low or "citrullin" in low:
        return "PTMs / Open & Offset Search"
    return "Standard DDA & LFQ"


def detect_active_tools(params: dict[str, str]) -> list[str]:
    """Inspect a .workflow dict and return the ordered pipeline of enabled FragPipe modules."""
    tools: list[str] = []
    if params.get("diaumpire.run-diaumpire") == "true":
        tools.append("DIA-Umpire")
    if params.get("diatracer.run-diatracer") == "true":
        tools.append("diaTracer")
    if params.get("msfragger.run-msfragger") == "true":
        tools.append("MSFragger")
    if params.get("crystalc.run-crystalc") == "true":
        tools.append("Crystal-C")
    if params.get("run-validation-tab", "true") == "true":
        if params.get("msbooster.run-msbooster") == "true":
            tools.append("MSBooster")
        if params.get("run-psm-validation", "true") == "true":
            if params.get("percolator.run-percolator") == "true":
                tools.append("Percolator")
            elif params.get("peptide-prophet.run-peptide-prophet") == "true":
                tools.append("PeptideProphet")
        if params.get("ptmprophet.run-ptmprophet") == "true":
            tools.append("PTMProphet")
        if params.get("protein-prophet.run-protein-prophet") == "true":
            tools.append("ProteinProphet")
        if params.get("phi-report.run-report") == "true":
            tools.append("Philosopher")
    if params.get("ptmshepherd.run-shepherd") == "true":
        tools.append("PTM-Shepherd")
    if params.get("opair.run-opair") == "true":
        tools.append("O-Pair")
    if params.get("mbg.run-mbg") == "true":
        tools.append("MBG")
    if params.get("quantitation.run-label-free-quant") == "true":
        if params.get("ionquant.run-ionquant") == "true":
            tools.append("IonQuant")
        elif params.get("freequant.run-freequant") == "true":
            tools.append("FreeQuant")
    if params.get("tmtintegrator.run-tmtintegrator") == "true":
        tools.append("TMT-Integrator")
    if params.get("speclibgen.run-speclibgen") == "true":
        tools.append("EasyPQP (SpecLib)")
    if params.get("diann.run-dia-nn") == "true":
        tools.append("DIA-NN")
    if params.get("skyline.run-skyline") == "true":
        tools.append("Skyline")
    if params.get("fpop.fragpipe.fpop.run-fpop") == "true":
        tools.append("FPOP")
    if params.get("saintexpress.run-saint-express") == "true":
        tools.append("SAINTexpress")
    return tools


def map_key_to_tab(key: str) -> str:
    """Map any of the 411 FragPipe .workflow parameter keys to its exact GUI tab ID."""
    if key.startswith(("diaumpire.", "diatracer.")):
        return "dia-pseudo-ms2"
    if key.startswith(("database.", "metaproteomics.")):
        return "database"
    if key.startswith("msfragger."):
        return "msfragger"
    if key in ("run-validation-tab", "run-psm-validation") or key.startswith(
        ("crystalc.", "msbooster.", "percolator.", "peptide-prophet.", "ptmprophet.", "protein-prophet.", "phi-report.")
    ):
        return "validation"
    if key.startswith(("opair.", "mbg.")) or key.startswith("ptmshepherd.glyco") or key in (
        "ptmshepherd.run_glyco_mode",
        "ptmshepherd.n_glyco",
        "ptmshepherd.cap_y_ions",
        "ptmshepherd.remove_glycan_delta_mass",
        "ptmshepherd.print_full_glyco_params",
        "ptmshepherd.use_glycan_fragment_probs",
    ):
        return "glyco"
    if key.startswith("ptmshepherd."):
        return "ptms"
    if key.startswith(("ionquant.", "freequant.", "quantitation.")):
        return "quant-ms1"
    if key.startswith("tmtintegrator."):
        return "quant-isobaric"
    if key.startswith("speclibgen."):
        return "speclib"
    if key.startswith("transfer-learning."):
        return "transfer-learning"
    if key.startswith("diann."):
        return "quant-dia"
    if key.startswith("skyline."):
        return "skyline"
    if key.startswith("tab-run.") or key == "workdir":
        return "run"
    if key.startswith(("saintexpress.", "fpop.")):
        return "downstream"
    return "workflow"


def _humanize_key(key: str) -> str:
    tail = key.split(".", 1)[1] if "." in key else key
    tail = tail.replace("misc.fragger.", "").replace("easypqp.", "EasyPQP ")
    tail = tail.replace("_", " ").replace("-", " ").replace(".", " / ")
    return tail[:1].upper() + tail[1:]


@dataclass
class WorkflowCatalog:
    """In-memory index of all 78 official FragPipe workflows and full 411-key schema."""

    workflows: dict[str, dict[str, str]] = field(default_factory=dict)
    summaries: list[WorkflowSummary] = field(default_factory=list)
    enzymes: list[EnzymeDef] = field(default_factory=list)
    ui_translations: dict[str, list[EnumOption]] = field(default_factory=dict)
    schema: list[ParameterSchema] = field(default_factory=list)

    @classmethod
    def load(cls) -> "WorkflowCatalog":
        enzymes = load_enzymes()
        ui_trans = load_ui_translations()
        workflows: dict[str, dict[str, str]] = {}
        observed_values: dict[str, set[str]] = {}

        for path in sorted(WORKFLOWS_DIR.glob("*.workflow")):
            name = path.stem
            parsed = parse_workflow_text(path.read_text(encoding="utf-8", errors="replace"))
            # Ensure database.db-path exists in schema/defaults even though presets leave it unset
            parsed.setdefault("database.db-path", "")
            parsed.setdefault("workflow.ram", "0")
            parsed.setdefault("workflow.threads", "16")
            workflows[name] = parsed
            for k, v in parsed.items():
                observed_values.setdefault(k, set()).add(v)

        # Order summaries with pinned presets at the top
        pinned_rank = {w: idx for idx, w in enumerate(PINNED_WORKFLOWS)}
        ordered_names = sorted(
            workflows.keys(),
            key=lambda n: (0 if n in pinned_rank else 1, pinned_rank.get(n, 999), n.lower()),
        )

        summaries: list[WorkflowSummary] = []
        for name in ordered_names:
            p = workflows[name]
            rec_dt, rec_im = infer_workflow_lcms_mode(name, p)
            summaries.append(
                WorkflowSummary(
                    name=name,
                    category=categorize_workflow(name),
                    pinned=name in pinned_rank,
                    description=clean_workflow_description(p.get("workflow.description", "")),
                    saved_with_ver=p.get("workflow.saved-with-ver", "24.0"),
                    active_tools=detect_active_tools(p),
                    recommended_data_type=rec_dt,
                    recommended_im_ms=rec_im,
                )
            )

        # Build complete parameter schema across all observed keys
        default_wf = workflows.get("LFQ-MBR") or next(iter(workflows.values()), {})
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
                # Note: some ionquant keys in ui.translations map true/false to 1/0
                opts = ui_trans[key]
                if {o.label.lower() for o in opts} == {"true", "false"} and non_empty <= {"0", "1", "true", "false"}:
                    vtype = "enum"
                    options = opts
                else:
                    vtype = "enum"
                    options = opts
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

        return cls(
            workflows=workflows,
            summaries=summaries,
            enzymes=enzymes,
            ui_translations=ui_trans,
            schema=schema,
        )

    def format_param_display(self, key: str, val: str) -> str:
        """Convert raw .workflow values into human-readable labels using ui.translations & Mod tables."""
        if key in ("msfragger.table.var-mods", "msfragger.table.fix-mods"):
            mods = [m for m in parse_mods_table(val) if m.enabled and m.mass_delta != 0.0]
            if not mods:
                return "None enabled"
            return ", ".join(
                f"{m.sites.strip()} ({'+' if m.mass_delta > 0 else ''}{_format_float_mod(m.mass_delta)})"
                for m in mods
            )
        if key in self.ui_translations:
            for opt in self.ui_translations[key]:
                if opt.value == val:
                    return opt.label if opt.label == val else f"{opt.label} ({val})"
        return val if val != "" else "(empty)"

    def summarize_configured_groups(self, params: dict[str, str]) -> list[TabConfiguredGroup]:
        """Return per-tab list of essential + non-default parameters configured by this workflow."""
        baseline = self.workflows.get("Basic-Search", {})
        tab_title_map = {t["id"]: t["title"] for t in FRAGPIPE_TABS}
        tab_order = {t["id"]: idx for idx, t in enumerate(FRAGPIPE_TABS)}

        # Always show core identity keys so users see tolerances, enzyme, mods, and quant mode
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
            "percolator.run-percolator",
            "peptide-prophet.run-peptide-prophet",
            "ptmprophet.run-ptmprophet",
            "phi-report.filter",
            "ionquant.mbr",
            "ionquant.maxlfq",
            "ionquant.normalization",
            "ionquant.use-labeling",
            "diann.q-value",
            "diann.quantification-strategy",
            "diann.quantification-strategy-2",
        }

        # Map disabled module prefixes so we don't clutter summary with inactive sub-parameters
        inactive_prefixes: list[str] = []
        if params.get("diaumpire.run-diaumpire") != "true":
            inactive_prefixes.append("diaumpire.")
        if params.get("diatracer.run-diatracer") != "true":
            inactive_prefixes.append("diatracer.")
        if params.get("ptmshepherd.run-shepherd") != "true" and params.get("ptmshepherd.run_glyco_mode") != "true":
            inactive_prefixes.append("ptmshepherd.")
        if params.get("opair.run-opair") != "true":
            inactive_prefixes.append("opair.")
        if params.get("mbg.run-mbg") != "true":
            inactive_prefixes.append("mbg.")
        if not (params.get("quantitation.run-label-free-quant") == "true" and params.get("ionquant.run-ionquant") == "true"):
            inactive_prefixes.append("ionquant.")
        if not (params.get("quantitation.run-label-free-quant") == "true" and params.get("freequant.run-freequant") == "true"):
            inactive_prefixes.append("freequant.")
        if params.get("tmtintegrator.run-tmtintegrator") != "true":
            inactive_prefixes.append("tmtintegrator.")
        if params.get("speclibgen.run-speclibgen") != "true":
            inactive_prefixes.append("speclibgen.")
        if params.get("diann.run-dia-nn") != "true":
            inactive_prefixes.append("diann.")
        if params.get("skyline.run-skyline") != "true":
            inactive_prefixes.append("skyline.")
        if params.get("transfer-learning.run-transfer-learning") != "true":
            inactive_prefixes.append("transfer-learning.")
        if params.get("saintexpress.run-saint-express") != "true":
            inactive_prefixes.append("saintexpress.")
        if params.get("fpop.fragpipe.fpop.run-fpop") != "true" and params.get("fpop.coadaptr.fpop.run-fpop-coadaptr") != "true":
            inactive_prefixes.append("fpop.")

        grouped: dict[str, list[ConfiguredParamHighlight]] = {}
        schema_by_key = {s.key: s for s in self.schema}

        for key in sorted(params.keys()):
            if key.startswith(("workflow.saved-with-ver", "workflow.description", "database.db-path", "workflow.ram", "workflow.threads")):
                continue
            if any(key.startswith(pref) for pref in inactive_prefixes):
                continue

            val = params.get(key, "")
            base_val = baseline.get(key, "")
            is_run_toggle = ".run-" in key or key.startswith("run-")
            if key not in essential_keys and val == base_val and not (is_run_toggle and val == "true"):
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


CATALOG = WorkflowCatalog.load()
