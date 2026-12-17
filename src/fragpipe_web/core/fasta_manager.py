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
from datetime import UTC, datetime
from http import HTTPStatus
from pathlib import Path
from typing import Any

import httpx
from loguru import logger
from pydantic import BaseModel, Field

DATA_FASTA_DIR = Path(__file__).resolve().parent.parent / "data" / "fasta"
CONTAM_CRAP_118_PATH = DATA_FASTA_DIR / "philosopher_contam_crap118.fas"
CONTAM_UNIV_381_PATH = DATA_FASTA_DIR / "philosopher_contam_universal381.fas"
IRT_FUSION_PATH = DATA_FASTA_DIR / "irtfusion.fasta"
PIERCE_IRT_PATH = DATA_FASTA_DIR / "Pierce_iRT.fasta"

DEFAULT_DB_WORKSPACE = Path(
    os.environ.get(
        "FRAGPIPE_DB_WORKSPACE",
        str(Path.cwd() / "databases_workspace"),
    )
).resolve()

UNIPROT_STREAM_URL = "https://rest.uniprot.org/uniprotkb/stream"

# Common organisms from FragPipe Bundle.properties + other model organisms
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
    """One sequence and its header without the leading angle bracket."""

    header: str  # without leading '>'
    sequence: str


class PreparedFastaInfo(BaseModel):
    """Location and sequence statistics for a prepared database."""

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


class FastaOptions(BaseModel):
    """Database preparation options shared by uploaded and downloaded files."""

    add_decoys: bool = Field(True, alias="addDecoys")
    add_contaminants: bool = Field(True, alias="addContaminants")
    contaminant_set: str = Field("crap118", alias="contaminantSet")  # "crap118" | "universal381"
    add_irt: bool = Field(False, alias="addIrt")
    decoy_prefix: str = Field("rev_", alias="decoyPrefix")

    model_config = {"populate_by_name": True}


class UniprotDownloadRequest(FastaOptions):
    """UniProt query and requested database options."""

    uniprot_id: str = Field(..., alias="uniprotId")
    reviewed_only: bool = Field(True, alias="reviewedOnly")
    include_isoforms: bool = Field(False, alias="includeIsoforms")


class ServerPathPrepareRequest(FastaOptions):
    """Local database path and requested preparation options."""

    source_path: str = Field(..., alias="sourcePath")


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
            cur_header = line[1:].strip() or None
            cur_seq = []
        elif cur_header is not None:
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
    first_word = header.split(maxsplit=1)[0]
    is_contam = first_word.lower().startswith("contam_") or "|contam_" in first_word.lower()
    stripped = re.sub(r"^contam_", "", first_word, flags=re.IGNORECASE)
    _, _, remainder = stripped.partition("|")
    accession = remainder.partition("|")[0]
    if accession:
        return (is_contam, accession)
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
    """Read a bundled retention time reference."""
    src_path = PIERCE_IRT_PATH if irt_set == "pierce_irt" else IRT_FUSION_PATH
    if not src_path.exists():
        return []
    return parse_fasta_records(src_path.read_text(encoding="utf-8"))


def _split_records(
    raw_fasta_text: str, decoy_tag: str
) -> tuple[list[FastaRecord], list[FastaRecord]]:
    parsed = parse_fasta_records(raw_fasta_text)
    if not parsed:
        msg = "Input FASTA contains 0 valid protein sequences."
        raise ValueError(msg)

    # Strip any existing decoys if we are generating fresh decoys so we never double-reverse
    # (rev_rev_)
    known_decoy_prefixes = (decoy_tag, "rev_", "REV_", "DECOY_", "decoy_")
    forward_targets: list[FastaRecord] = []
    existing_decoys: list[FastaRecord] = []
    for r in parsed:
        if r.header.startswith(known_decoy_prefixes):
            existing_decoys.append(r)
        else:
            forward_targets.append(r)

    if not forward_targets:
        msg = "Input FASTA contained only decoy entries and 0 target sequences."
        raise ValueError(msg)

    return forward_targets, existing_decoys


def _forward_records(
    forward_targets: list[FastaRecord], options: FastaOptions
) -> tuple[list[FastaRecord], int]:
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

    if options.add_contaminants:
        for c_rec in load_bundled_contaminants(
            contaminant_set=options.contaminant_set, add_contam_prefix=True
        ):
            key = _extract_dedup_key(c_rec.header)
            if key not in seen_keys:
                seen_keys.add(key)
                final_forward.append(c_rec)
                added_contam_count += 1

    if options.add_irt:
        for irt_rec in load_bundled_irt():
            key = _extract_dedup_key(irt_rec.header)
            if key not in seen_keys:
                seen_keys.add(key)
                final_forward.append(irt_rec)

    return final_forward, added_contam_count


def _database_filename(
    base_name: str,
    options: FastaOptions,
    decoy_count: int,
    reviewed_tag: bool,
    added_contam_count: int,
) -> str:
    # Construct Philosopher-style filename: YYYY-MM-DD-[decoys-][reviewed-][contam-]<stem>.fas
    date_prefix = datetime.now(UTC).strftime("%Y-%m-%d")
    tags: list[str] = [date_prefix]
    if options.add_decoys or decoy_count > 0:
        tags.append("decoys")
    if reviewed_tag:
        tags.append("reviewed")
    if options.add_contaminants or added_contam_count > 0:
        tags.append("contam")
    if options.add_irt:
        tags.append("iRT")
    clean_stem = _sanitize_fasta_stem(base_name)
    return "-".join(tags) + f"-{clean_stem}.fas"


def build_prepared_fasta(
    raw_fasta_text: str,
    base_name: str,
    source_type: str,
    source_label: str,
    options: FastaOptions,
    reviewed_tag: bool = False,
    workspace_dir: Path = DEFAULT_DB_WORKSPACE,
) -> PreparedFastaInfo:
    """Prepare a FASTA file with optional contaminants, iRT and decoys."""
    workspace_dir.mkdir(parents=True, exist_ok=True)
    decoy_tag = (options.decoy_prefix or "rev_").strip() or "rev_"

    forward_targets, existing_decoys = _split_records(raw_fasta_text, decoy_tag)
    final_forward, added_contam_count = _forward_records(forward_targets, options)
    all_records: list[FastaRecord] = list(final_forward)
    decoy_count = 0

    if options.add_decoys:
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

    filename = _database_filename(base_name, options, decoy_count, reviewed_tag, added_contam_count)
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
        includes_contaminants=(options.add_contaminants or added_contam_count > 0),
        includes_irt=options.add_irt,
        size_bytes=out_path.stat().st_size,
        created_at=datetime.now(UTC).isoformat(),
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
        msg = "UniProt identifier cannot be empty."
        raise ValueError(msg)

    # Case 1: Proteome ID (UP...)
    up_match = re.fullmatch(r"(UP\d{6,12})", ident, flags=re.IGNORECASE)
    if up_match:
        up_id = up_match.group(1).upper()
        q = f"(proteome:{up_id})"
        if reviewed_only:
            q += " AND (reviewed:true)"
        return q, up_id

    # Case 2: Taxonomy ID ('9606' or 'taxon:9606' or 'taxonomy:9606')
    tax_match = re.fullmatch(
        r"(?:taxon(?:omy)?_?(?:id)?:?\s*)?(\d{2,9})", ident, flags=re.IGNORECASE
    )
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
        if resp.status_code != HTTPStatus.OK:
            msg = (
                f"UniProt API returned HTTP {resp.status_code} for query '{query}': "
                f"{resp.text[:300]}"
            )
            raise ValueError(msg)
        fasta_text = resp.text
    finally:
        if owns_client:
            await client.aclose()

    if not fasta_text.strip():
        hint = (
            (
                " Try unchecking 'Reviewed (Swiss-Prot) sequences only' if this proteome has only "
                "TrEMBL entries."
            )
            if req.reviewed_only
            else ""
        )
        msg = f"UniProt returned 0 sequences for '{req.uniprot_id}' (query: {query}).{hint}"
        raise ValueError(msg)

    return build_prepared_fasta(
        raw_fasta_text=fasta_text,
        base_name=clean_label,
        source_type="uniprot",
        source_label=f"UniProt {req.uniprot_id.strip()}",
        options=req,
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
                    created_at=datetime.fromtimestamp(p.stat().st_mtime, tz=UTC).isoformat(),
                )
            )
        except OSError as exc:
            logger.warning("Unable to read {}: {}", p, exc)
    return items
