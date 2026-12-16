"""Tests for Philosopher-compatible Local FASTA preparation & UniProt downloader."""

from __future__ import annotations

import gzip
import re
from pathlib import Path

import httpx
import pytest

from app.core import fasta_manager
from app.core.fasta_manager import (
    UniprotDownloadRequest,
    build_prepared_fasta,
    build_uniprot_query,
    download_and_prepare_uniprot_fasta,
    load_bundled_contaminants,
    load_bundled_irt,
    parse_fasta_records,
)
from app.main import app

SAMPLE_LOCAL_FASTA = """\
>sp|P02768|ALBU_HUMAN Albumin OS=Homo sapiens OX=9606 GN=ALB PE=1 SV=2
MKWVTFISLLFLFSSAYSRGVFRRDAHKSEVAHRFKDLGEENFKALVLIAFAQYLQQCPF
EDHVKLVNEVTEFAKTCVADESAENCDKSLHTLFGDKLCTVATLRETYGEMADCCAKQEP
>sp|P04406|G3P_HUMAN Glyceraldehyde-3-phosphate dehydrogenase OS=Homo sapiens OX=9606 GN=GAPDH PE=1 SV=3
MGKVKVGVNGFGRIGRLVTRAAFNSGKVDIVAINDPFIDLNYMVYMFQYDSTHGKFHGTV
KAENGKLVINGNPITIFQERDPSKIKWGDAGAEYVVESTGVFTTMEKAGAHLQGGAKRVI
"""


def test_bundled_philosopher_contaminants_and_irt_assets() -> None:
    """Ensure official Philosopher cRAP (118), Universal (381), and iRT FASTAs are bundled."""
    crap = load_bundled_contaminants("crap118", add_contam_prefix=True)
    univ = load_bundled_contaminants("universal381", add_contam_prefix=True)
    irt = load_bundled_irt()

    assert len(crap) == 118
    assert all(r.header.startswith("contam_") for r in crap)
    assert any("P00761|TRYP_PIG" in r.header for r in crap)

    assert len(univ) == 381
    assert all(r.header.startswith("contam_") for r in univ)

    assert len(irt) == 1
    assert "LGGNEQVTR" in irt[0].sequence


def test_build_prepared_fasta_exact_philosopher_reversed_decoys(tmp_path: Path) -> None:
    """Verify target + contam_ + iRT + exact seq[::-1] rev_ decoys and FragPipe-safe filename."""
    info = build_prepared_fasta(
        raw_fasta_text=SAMPLE_LOCAL_FASTA,
        base_name="My Custom Targets (2026).fasta",
        source_type="local_upload",
        source_label="My Custom Targets",
        add_decoys=True,
        add_contaminants=True,
        contaminant_set="crap118",
        add_irt=True,
        decoy_prefix="rev_",
        workspace_dir=tmp_path,
    )

    # 2 user targets + 1 iRT = 3 targets; 118 cRAP contaminants -> 121 forward + 121 decoys = 242
    assert info.target_sequences == 3
    assert info.contaminant_sequences == 118
    assert info.decoy_sequences == 121
    assert info.total_sequences == 242
    assert info.decoy_pct == 50.0

    # FragPipe TabDatabase.disallowedFastaPattern rejects [^A-Za-z0-9_:\\/.+-]
    assert re.search(r"[^A-Za-z0-9_:\\/.+-]", info.filename) is None

    records = parse_fasta_records(Path(info.path).read_text(encoding="utf-8"))
    assert len(records) == 242
    by_header = {r.header: r.sequence for r in records}

    # Verify exact sequence reversal for user target, contaminant, and iRT
    albu_hdr = next(h for h in by_header if h.startswith("sp|P02768|ALBU_HUMAN"))
    assert by_header[f"rev_{albu_hdr}"] == by_header[albu_hdr][::-1]

    tryp_hdr = next(h for h in by_header if "P00761|TRYP_PIG" in h and not h.startswith("rev_"))
    assert tryp_hdr.startswith("contam_")
    assert by_header[f"rev_{tryp_hdr}"] == by_header[tryp_hdr][::-1]


def test_no_double_reversal_or_duplicate_contaminants(tmp_path: Path) -> None:
    """Re-preparing an already-decoyed FASTA must never produce rev_rev_ entries."""
    first = build_prepared_fasta(
        raw_fasta_text=SAMPLE_LOCAL_FASTA,
        base_name="round1.fasta",
        source_type="local_upload",
        source_label="round1",
        add_decoys=True,
        add_contaminants=True,
        workspace_dir=tmp_path / "r1",
    )
    second = build_prepared_fasta(
        raw_fasta_text=Path(first.path).read_text(encoding="utf-8"),
        base_name="round2.fasta",
        source_type="local_upload",
        source_label="round2",
        add_decoys=True,
        add_contaminants=True,
        workspace_dir=tmp_path / "r2",
    )

    assert second.total_sequences == first.total_sequences == 240
    assert second.decoy_pct == 50.0
    recs = parse_fasta_records(Path(second.path).read_text(encoding="utf-8"))
    assert not any(r.header.startswith("rev_rev_") for r in recs)


def test_uniprot_query_builder_formats() -> None:
    q1, lbl1 = build_uniprot_query("UP000005640", reviewed_only=True)
    assert q1 == "(proteome:UP000005640) AND (reviewed:true)"
    assert lbl1 == "UP000005640"

    q2, lbl2 = build_uniprot_query("up000000589", reviewed_only=False)
    assert q2 == "(proteome:UP000000589)"
    assert lbl2 == "UP000000589"

    q3, lbl3 = build_uniprot_query("9606", reviewed_only=True)
    assert q3 == "(organism_id:9606) AND (reviewed:true)"
    assert lbl3 == "taxid_9606"

    q4, lbl4 = build_uniprot_query("P02768, P04406", reviewed_only=True)
    assert q4 == "(accession:P02768 OR accession:P04406)"
    assert lbl4 == "P02768_plus_1"


@pytest.mark.asyncio
async def test_download_uniprot_with_mock_transport(tmp_path: Path) -> None:
    """Verify UniProt REST streaming query parameters and downstream decoy+contaminant assembly."""
    captured_params: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url).startswith(fasta_manager.UNIPROT_STREAM_URL)
        captured_params.update(dict(request.url.params))
        return httpx.Response(200, text=SAMPLE_LOCAL_FASTA)

    mock_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    try:
        req = UniprotDownloadRequest(
            uniprotId="UP000005640",
            reviewedOnly=True,
            includeIsoforms=True,
            addDecoys=True,
            addContaminants=True,
            contaminantSet="crap118",
            addIrt=False,
            decoyPrefix="rev_",
        )
        info = await download_and_prepare_uniprot_fasta(
            req,
            workspace_dir=tmp_path,
            http_client=mock_client,
        )
    finally:
        await mock_client.aclose()

    assert captured_params["format"] == "fasta"
    assert captured_params["query"] == "(proteome:UP000005640) AND (reviewed:true)"
    assert captured_params["includeIsoform"] == "true"

    assert info.target_sequences == 2
    assert info.contaminant_sequences == 118
    assert info.decoy_sequences == 120
    assert info.total_sequences == 240
    assert info.decoy_pct == 50.0
    assert "decoys-reviewed-contam-UP000005640.fas" in info.filename


@pytest.mark.asyncio
async def test_fasta_fastapi_endpoints_local_upload_and_uniprot(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """End-to-end test of /api/fasta/upload-local (.gz), /download-uniprot, /inspect, /prepared, /files."""
    monkeypatch.setattr(fasta_manager, "DEFAULT_DB_WORKSPACE", tmp_path)

    # Mock UniProt external call inside endpoint so test runs offline in sandbox
    async def fake_uniprot_download(
        req: UniprotDownloadRequest,
        workspace_dir: Path = tmp_path,
        http_client: httpx.AsyncClient | None = None,
    ) -> fasta_manager.PreparedFastaInfo:
        mock_transport = httpx.MockTransport(lambda r: httpx.Response(200, text=SAMPLE_LOCAL_FASTA))
        async with httpx.AsyncClient(transport=mock_transport) as c:
            return await download_and_prepare_uniprot_fasta(req, workspace_dir=workspace_dir, http_client=c)

    monkeypatch.setattr("app.main.download_and_prepare_uniprot_fasta", fake_uniprot_download)

    gz_bytes = gzip.compress(SAMPLE_LOCAL_FASTA.encode("utf-8"))

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        # 1. Presets list
        presets_res = await client.get("/api/fasta/uniprot-presets")
        assert presets_res.status_code == 200
        assert any(p["id"] == "UP000005640" for p in presets_res.json())

        # 2. Local gzipped FASTA upload with universal381 contaminants + decoys
        upload_res = await client.post(
            "/api/fasta/upload-local",
            files={"file": ("custom targets.fasta.gz", gz_bytes, "application/gzip")},
            data={
                "add_decoys": "true",
                "add_contaminants": "true",
                "contaminant_set": "universal381",
                "add_irt": "false",
                "decoy_prefix": "rev_",
            },
        )
        assert upload_res.status_code == 200, upload_res.text
        up_info = upload_res.json()
        assert up_info["target_sequences"] == 2
        assert up_info["contaminant_sequences"] == 381
        assert up_info["decoy_sequences"] == 383
        assert up_info["total_sequences"] == 766
        assert up_info["decoy_pct"] == 50.0

        # 3. Inspect prepared server path
        insp_res = await client.get(
            "/api/fasta/inspect",
            params={"path": up_info["path"], "decoyPrefix": "rev_"},
        )
        assert insp_res.status_code == 200
        assert insp_res.json()["total_sequences"] == 766
        assert insp_res.json()["decoy_pct"] == 50.0

        # 4. UniProt download endpoint
        uni_res = await client.post(
            "/api/fasta/download-uniprot",
            json={
                "uniprotId": "P02768,P04406",
                "reviewedOnly": True,
                "includeIsoforms": False,
                "addDecoys": True,
                "addContaminants": True,
                "contaminantSet": "crap118",
                "addIrt": True,
                "decoyPrefix": "rev_",
            },
        )
        assert uni_res.status_code == 200, uni_res.text
        uni_info = uni_res.json()
        assert uni_info["target_sequences"] == 3  # 2 accessions + 1 iRT
        assert uni_info["contaminant_sequences"] == 118
        assert uni_info["decoy_sequences"] == 121
        assert uni_info["total_sequences"] == 242

        # 5. Prepared list & file download
        prep_res = await client.get("/api/fasta/prepared")
        assert prep_res.status_code == 200
        assert len(prep_res.json()) == 2

        dl_res = await client.get(f"/api/fasta/files/{uni_info['filename']}")
        assert dl_res.status_code == 200
        assert ">rev_contam_" in dl_res.text
