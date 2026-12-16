"""FragPipe / Philosopher-Compatible FASTA Database Builder & UniProt Downloader.

Replicates FragPipe's `TabDatabase.java`, `DbUniprotIdPanel.java`, `CmdDatabaseDownload.java`,
and `CmdDatabaseUpdate.java`:
1. Local FASTA processing (from browser upload or server path):
   - Parses target protein entries (stripping pre-existing decoys if regenerating)
   - Appends official Philosopher cRAP (118) or Universal (381) contaminants with `contam_` prefix
   - Optionally appends Biognosys iRT fusion peptide (`irtfusion.fasta`)
   - Appends exact reversed decoy sequences (`>rev_<header>` + `sequence[::-1]`)
   - Saves FragPipe-safe filename `YYYY-MM-DD-decoys-contam-<name>.fas`
2. UniProt identifier download:
   - Supports UniProt Proteome IDs (`UP000005640`), NCBI Taxonomy IDs (`9606` / `taxon:9606`),
     and single or comma/space-separated UniProtKB Accessions (`P02768`, `P02768,P04406`)
   - Supports `reviewed_only` (Swiss-Prot), `include_isoforms`, `add_contaminants`,
     `add_decoys`, and `add_irt`.
"""

from __future__ import annotations

import gzip
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from pydantic import BaseModel, Field

DATA_FASTA_DIR = Path(__file__).resolve().parent.parent / "data" / "fasta"
CONTAM_CRAP_118_PATH = DATA_FASTA_DIR / "philosopher_contam_crap118.fas"
CONTAM_UNIV_381_PATH = DATA_FASTA_DIR / "philosopher_contam_universal381.fas"
IRT_FUSION_PATH = DATA_FASTA_DIR / "irtfusion.fasta"
PIERCE_IRT_PATH = DATA_FASTA_DIR / "Pierce_iRT.fasta"

DEFAULT_DB_WORKSPACE = Path(
    os.environ.get(
        "FRAGPIPE_DB_WORKSPACE",
        str(Path(__file__).resolve().parent.parent.parent / "databases_workspace"),
    )
)

UNIPROT_STREAM_URL = "https://rest.uniprot.org/uniprotkb/stream"

# Common organisms from FragPipe Bundle.properties + FGCZ model organisms
COMMON_UNIPROT_ORGANISMS: list[dict[str, str]] = [
    {"id": "UP000005640", "label": "Homo sapiens (Human) — UP000005640"},
    {"id": "UP000000589", "label": "Mus musculus (Mouse) — UP000000589"},
    {"id": "UP000002311", "label": "Saccharomyces cerevisiae (Yeast) — UP000002311"},
    {"id": "UP000002494", "label": "Rattus norvegicus (Rat) — UP000002494"},
    {"id": "UP000006548", "label": "Arabidopsis thaliana — UP000006548"},
    {"id": "UP000000803", "label": "Drosophila melanogaster (Fruit fly) — UP000000803"},
    {"id": "UP000001940", "label": "Caenorhabditis elegans — UP000001940"},
    {"id": "UP000000437", "label": "Danio rerio (Zebrafish) — UP000000437"},
    {"id": "UP000000625", "label": "Escherichia coli (strain K12) — UP000000625"},
    {"id": "UP000464024", "label": "SARS-CoV-2 (COVID-19) — UP000464024"},
]


class FastaRecord(BaseModel):
    header: str  # without leading '>'
    sequence: str


class PreparedFastaInfo(BaseModel):
    filename: str
    path: str
    source_type: str  # "local_upload" | "server_path" | "uniprot"
    source_label: str
    total_sequences: int
    target_sequences: int
    contaminant_sequences: int
    decoy_sequences: int
    decoy_pct: float
    decoy_prefix: str
    includes_contaminants: bool
    includes_irt: bool
    size_bytes: int
    created_at: str


class UniprotDownloadRequest(BaseModel):
    uniprot_id: str = Field(..., alias="uniprotId")
    reviewed_only: bool = Field(True, alias="reviewedOnly")
    include_isoforms: bool = Field(False, alias="includeIsoforms")
    add_decoys: bool = Field(True, alias="addDecoys")
    add_contaminants: bool = Field(True, alias="addContaminants")
    contaminant_set: str = Field("crap118", alias="contaminantSet")  # "crap118" | "universal381"
    add_irt: bool = Field(False, alias="addIrt")
    decoy_prefix: str = Field("rev_", alias="decoyPrefix")

    model_config = {"populate_by_name": True}


class ServerPathPrepareRequest(BaseModel):
    source_path: str = Field(..., alias="sourcePath")
    add_decoys: bool = Field(True, alias="addDecoys")
    add_contaminants: bool = Field(True, alias="addContaminants")
    contaminant_set: str = Field("crap118", alias="contaminantSet")
    add_irt: bool = Field(False, alias="addIrt")
    decoy_prefix: str = Field("rev_", alias="decoyPrefix")

    model_config = {"populate_by_name": True}


def parse_fasta_records(text: str) -> list[FastaRecord]:
    """Parse FASTA text into ordered (header_without_gt, uppercase_sequence) records."""
    records: list[FastaRecord] = []
    cur_header: str | None = None
    cur_seq: list[str] = []

    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith(";"):
            continue
        if line.startswith(">"):
            if cur_header is not None and cur_seq:
                records.append(FastaRecord(header=cur_header, sequence="".join(cur_seq)))
            cur_header = line[1:].strip()
            cur_seq = []
        else:
            if cur_header is not None:
                # Remove internal whitespace or trailing '*' stop-codon symbols
                cleaned = re.sub(r"[\s*]+", "", line).upper()
                if cleaned:
                    cur_seq.append(cleaned)

    if cur_header is not None and cur_seq:
        records.append(FastaRecord(header=cur_header, sequence="".join(cur_seq)))

    return records


def _wrap_seq_60(seq: str) -> str:
    return "\n".join(seq[i : i + 60] for i in range(0, len(seq), 60))


def _extract_dedup_key(header: str) -> tuple[bool, str]:
    """Extract (is_contaminant, canonical_accession) matching Philosopher's header-prefixed map."""
    first_word = header.split()[0]
    is_contam = first_word.lower().startswith("contam_") or "|contam_" in first_word.lower()
    stripped = re.sub(r"^contam_", "", first_word, flags=re.IGNORECASE)
    parts = stripped.split("|")
    if len(parts) >= 2 and parts[1]:
        return (is_contam, parts[1])
    return (is_contam, stripped)


def _sanitize_fasta_stem(raw: str) -> str:
    """Ensure stem contains only FragPipe-allowed FASTA filename characters [A-Za-z0-9_+-]."""
    stem = re.sub(r"\.(fasta|fas|fa)(\.gz)?$", "", raw.strip(), flags=re.IGNORECASE)
    stem = re.sub(r"[^A-Za-z0-9_+\-]", "_", stem)
    stem = re.sub(r"_+", "_", stem).strip("_")
    return stem or "custom_db"


def inspect_fasta_records(records: list[FastaRecord], decoy_prefix: str = "rev_") -> dict[str, Any]:
    """Compute target, contaminant, and decoy counts & auto-detect decoy tag if needed."""
    total = len(records)
    if total == 0:
        return {
            "total_sequences": 0,
            "target_sequences": 0,
            "contaminant_sequences": 0,
            "decoy_sequences": 0,
            "decoy_pct": 0.0,
            "detected_decoy_prefix": decoy_prefix,
        }

    detected_prefix = decoy_prefix
    decoys = sum(1 for r in records if r.header.startswith(decoy_prefix))
    if decoys == 0:
        for candidate in ("rev_", "DECOY_", "decoy_", "REV_", "XXX_"):
            c = sum(1 for r in records if r.header.startswith(candidate))
            if c > 0:
                detected_prefix = candidate
                decoys = c
                break

    non_decoys = [r for r in records if not r.header.startswith(detected_prefix)]
    contams = sum(
        1
        for r in non_decoys
        if r.header.lower().startswith("contam_") or "|contam_" in r.header.lower()
    )
    targets = len(non_decoys) - contams

    return {
        "total_sequences": total,
        "target_sequences": targets,
        "contaminant_sequences": contams,
        "decoy_sequences": decoys,
        "decoy_pct": round((decoys / total) * 100.0, 2),
        "detected_decoy_prefix": detected_prefix,
    }


def load_bundled_contaminants(
    contaminant_set: str = "crap118",
    add_contam_prefix: bool = True,
) -> list[FastaRecord]:
    """Load official Philosopher contaminant FASTA and apply `contam_` header prefix."""
    src_path = CONTAM_UNIV_381_PATH if contaminant_set == "universal381" else CONTAM_CRAP_118_PATH
    if not src_path.exists():
        return []
    raw_records = parse_fasta_records(src_path.read_text(encoding="utf-8"))
    out: list[FastaRecord] = []
    for r in raw_records:
        hdr = r.header
        if add_contam_prefix and not hdr.lower().startswith("contam_"):
            hdr = f"contam_{hdr}"
        out.append(FastaRecord(header=hdr, sequence=r.sequence))
    return out


def load_bundled_irt(irt_set: str = "irtfusion") -> list[FastaRecord]:
    src_path = PIERCE_IRT_PATH if irt_set == "pierce_irt" else IRT_FUSION_PATH
    if not src_path.exists():
        return []
    return parse_fasta_records(src_path.read_text(encoding="utf-8"))


def build_prepared_fasta(
    raw_fasta_text: str,
    base_name: str,
    source_type: str,
    source_label: str,
    add_decoys: bool = True,
    add_contaminants: bool = True,
    contaminant_set: str = "crap118",
    add_irt: bool = False,
    decoy_prefix: str = "rev_",
    reviewed_tag: bool = False,
    workspace_dir: Path = DEFAULT_DB_WORKSPACE,
) -> PreparedFastaInfo:
    """Build a Philosopher/FragPipe-ready FASTA file with contaminants, optional iRT, and reversed decoys."""
    workspace_dir.mkdir(parents=True, exist_ok=True)
    decoy_tag = (decoy_prefix or "rev_").strip() or "rev_"

    parsed = parse_fasta_records(raw_fasta_text)
    if not parsed:
        raise ValueError("Input FASTA contains 0 valid protein sequences.")

    # Strip any existing decoys if we are generating fresh decoys so we never double-reverse (rev_rev_)
    known_decoy_prefixes = (decoy_tag, "rev_", "REV_", "DECOY_", "decoy_")
    forward_targets: list[FastaRecord] = []
    existing_decoys: list[FastaRecord] = []
    for r in parsed:
        if r.header.startswith(known_decoy_prefixes):
            existing_decoys.append(r)
        else:
            forward_targets.append(r)

    if not forward_targets:
        raise ValueError("Input FASTA contained only decoy entries and 0 target sequences.")

    seen_keys: set[tuple[bool, str]] = set()
    final_forward: list[FastaRecord] = []
    for r in forward_targets:
        key = _extract_dedup_key(r.header)
        if key not in seen_keys:
            seen_keys.add(key)
            final_forward.append(r)

    added_contam_count = sum(
        1
        for r in final_forward
        if r.header.lower().startswith("contam_") or "|contam_" in r.header.lower()
    )

    if add_contaminants:
        for c_rec in load_bundled_contaminants(contaminant_set=contaminant_set, add_contam_prefix=True):
            key = _extract_dedup_key(c_rec.header)
            if key not in seen_keys:
                seen_keys.add(key)
                final_forward.append(c_rec)
                added_contam_count += 1

    if add_irt:
        for irt_rec in load_bundled_irt():
            key = _extract_dedup_key(irt_rec.header)
            if key not in seen_keys:
                seen_keys.add(key)
                final_forward.append(irt_rec)

    all_records: list[FastaRecord] = list(final_forward)
    decoy_count = 0

    if add_decoys:
        # Exact Philosopher convention: >rev_<header> with full reversed amino acid sequence
        for fwd in final_forward:
            all_records.append(
                FastaRecord(
                    header=f"{decoy_tag}{fwd.header}",
                    sequence=fwd.sequence[::-1],
                )
            )
            decoy_count += 1
    elif existing_decoys:
        all_records.extend(existing_decoys)
        decoy_count = len(existing_decoys)

    # Construct Philosopher-style filename: YYYY-MM-DD-[decoys-][reviewed-][contam-]<stem>.fas
    date_prefix = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    tags: list[str] = [date_prefix]
    if add_decoys or decoy_count > 0:
        tags.append("decoys")
    if reviewed_tag:
        tags.append("reviewed")
    if add_contaminants or added_contam_count > 0:
        tags.append("contam")
    if add_irt:
        tags.append("iRT")
    clean_stem = _sanitize_fasta_stem(base_name)
    filename = "-".join(tags) + f"-{clean_stem}.fas"
    out_path = (workspace_dir / filename).resolve()

    lines: list[str] = []
    for rec in all_records:
        lines.append(f">{rec.header}")
        lines.append(_wrap_seq_60(rec.sequence))
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    total = len(all_records)
    target_only = len(final_forward) - added_contam_count
    decoy_pct = round((decoy_count / total) * 100.0, 2) if total > 0 else 0.0

    return PreparedFastaInfo(
        filename=filename,
        path=str(out_path),
        source_type=source_type,
        source_label=source_label,
        total_sequences=total,
        target_sequences=target_only,
        contaminant_sequences=added_contam_count,
        decoy_sequences=decoy_count,
        decoy_pct=decoy_pct,
        decoy_prefix=decoy_tag,
        includes_contaminants=(add_contaminants or added_contam_count > 0),
        includes_irt=add_irt,
        size_bytes=out_path.stat().st_size,
        created_at=datetime.now(timezone.utc).isoformat(),
    )


def build_uniprot_query(raw_identifier: str, reviewed_only: bool) -> tuple[str, str]:
    """Translate a user UniProt identifier into an official UniProtKB REST search query.

    Supports:
      - Proteome IDs: 'UP000005640' -> '(proteome:UP000005640)'
      - Taxonomy IDs: '9606' or 'taxon:9606' -> '(organism_id:9606)'
      - Protein Accessions: 'P02768' or 'P02768, P04406' -> '(accession:P02768 OR accession:P04406)'
    """
    ident = raw_identifier.strip()
    if not ident:
        raise ValueError("UniProt identifier cannot be empty.")

    # Case 1: Proteome ID (UP...)
    up_match = re.fullmatch(r"(UP\d{6,12})", ident, flags=re.IGNORECASE)
    if up_match:
        up_id = up_match.group(1).upper()
        q = f"(proteome:{up_id})"
        if reviewed_only:
            q += " AND (reviewed:true)"
        return q, up_id

    # Case 2: Taxonomy ID ('9606' or 'taxon:9606' or 'taxonomy:9606')
    tax_match = re.fullmatch(r"(?:taxon(?:omy)?_?(?:id)?:?\s*)?(\d{2,9})", ident, flags=re.IGNORECASE)
    if tax_match:
        tax_id = tax_match.group(1)
        q = f"(organism_id:{tax_id})"
        if reviewed_only:
            q += " AND (reviewed:true)"
        return q, f"taxid_{tax_id}"

    # Case 3: One or more UniProtKB Accessions (e.g. P02768 or P02768,P04406)
    tokens = [t.strip().upper() for t in re.split(r"[,;\s]+", ident) if t.strip()]
    acc_re = re.compile(r"^[OPQ][0-9][A-Z0-9]{3}[0-9]$|^[A-NR-Z][0-9]([A-Z][A-Z0-9]{2}[0-9]){1,2}$")
    if tokens and all(acc_re.match(t) for t in tokens):
        or_clause = " OR ".join(f"accession:{t}" for t in tokens)
        label = tokens[0] if len(tokens) == 1 else f"{tokens[0]}_plus_{len(tokens) - 1}"
        return f"({or_clause})", label

    # Fallback: treat as raw UniProt query term (e.g. gene/organism keyword) if safe
    q = f"({ident})"
    if reviewed_only:
        q += " AND (reviewed:true)"
    return q, _sanitize_fasta_stem(ident)


async def download_and_prepare_uniprot_fasta(
    req: UniprotDownloadRequest,
    workspace_dir: Path = DEFAULT_DB_WORKSPACE,
    http_client: httpx.AsyncClient | None = None,
) -> PreparedFastaInfo:
    """Download FASTA sequences from UniProt REST API and build target+contam+decoy database."""
    query, clean_label = build_uniprot_query(req.uniprot_id, req.reviewed_only)
    params = {
        "format": "fasta",
        "query": query,
        "includeIsoform": "true" if req.include_isoforms else "false",
    }

    owns_client = http_client is None
    client = http_client or httpx.AsyncClient(timeout=180.0, follow_redirects=True)
    try:
        resp = await client.get(UNIPROT_STREAM_URL, params=params)
        if resp.status_code != 200:
            raise ValueError(
                f"UniProt API returned HTTP {resp.status_code} for query '{query}': {resp.text[:300]}"
            )
        fasta_text = resp.text
    finally:
        if owns_client:
            await client.aclose()

    if not fasta_text.strip():
        hint = (
            " Try unchecking 'Reviewed (Swiss-Prot) sequences only' if this proteome has only TrEMBL entries."
            if req.reviewed_only
            else ""
        )
        raise ValueError(f"UniProt returned 0 sequences for '{req.uniprot_id}' (query: {query}).{hint}")

    return build_prepared_fasta(
        raw_fasta_text=fasta_text,
        base_name=clean_label,
        source_type="uniprot",
        source_label=f"UniProt {req.uniprot_id.strip()}",
        add_decoys=req.add_decoys,
        add_contaminants=req.add_contaminants,
        contaminant_set=req.contaminant_set,
        add_irt=req.add_irt,
        decoy_prefix=req.decoy_prefix,
        reviewed_tag=req.reviewed_only,
        workspace_dir=workspace_dir,
    )


def decode_uploaded_fasta_bytes(raw_bytes: bytes, filename: str) -> str:
    """Decode plain or .gz FASTA upload bytes into UTF-8 text."""
    if filename.lower().endswith(".gz") or raw_bytes[:2] == b"\x1f\x8b":
        raw_bytes = gzip.decompress(raw_bytes)
    return raw_bytes.decode("utf-8", errors="replace")


def list_prepared_fastas(workspace_dir: Path = DEFAULT_DB_WORKSPACE) -> list[PreparedFastaInfo]:
    """Scan databases_workspace/ and return metadata for all prepared FASTA databases."""
    if not workspace_dir.exists():
        return []
    items: list[PreparedFastaInfo] = []
    for p in sorted(workspace_dir.iterdir(), key=lambda f: f.stat().st_mtime, reverse=True):
        if not p.is_file() or p.suffix.lower() not in (".fas", ".fasta", ".fa"):
            continue
        try:
            records = parse_fasta_records(p.read_text(encoding="utf-8", errors="replace"))
            stats = inspect_fasta_records(records)
            items.append(
                PreparedFastaInfo(
                    filename=p.name,
                    path=str(p.resolve()),
                    source_type="prepared",
                    source_label=p.name,
                    total_sequences=stats["total_sequences"],
                    target_sequences=stats["target_sequences"],
                    contaminant_sequences=stats["contaminant_sequences"],
                    decoy_sequences=stats["decoy_sequences"],
                    decoy_pct=stats["decoy_pct"],
                    decoy_prefix=stats["detected_decoy_prefix"],
                    includes_contaminants=stats["contaminant_sequences"] > 0,
                    includes_irt="iRT" in p.name,
                    size_bytes=p.stat().st_size,
                    created_at=datetime.fromtimestamp(p.stat().st_mtime, tz=timezone.utc).isoformat(),
                )
            )
        except Exception:
            continue
    return items
