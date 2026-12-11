import io
import pymupdf
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def _make_pdf(pages: list[str]) -> bytes:
    doc = pymupdf.open()
    for content in pages:
        page = doc.new_page()
        if content:
            page.insert_text((50, 72), content, fontsize=11)
    data = doc.tobytes()
    doc.close()
    return data


def test_workspace_archive_and_full_duplication():
    ws = client.post(
        "/api/v1/workspaces",
        json={"name": "Batch 1 Archive WS", "domain": "Energy ML", "description": "Electricity forecasting"},
    ).json()
    ws_id = ws["id"]

    pdf_bytes = _make_pdf([
        "Electricity Demand Forecasting Benchmark\nAbstract\nWe evaluate gradient boosting models for electricity demand forecasting. Our results demonstrate lower MAE than Ridge regression.",
        "2. Methodology\nWe use chronological train/test splits and weather features including temperature and calendar lag windows.",
    ])
    up = client.post(
        f"/api/v1/workspaces/{ws_id}/papers/upload",
        files={"file": ("energy_paper.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
    )
    assert up.status_code == 201

    dup = client.post(f"/api/v1/workspaces/{ws_id}/duplicate")
    assert dup.status_code == 201
    dup_id = dup.json()["id"]
    assert dup.json()["nodes_count"] == ws["nodes_count"] + 2

    arch = client.post(f"/api/v1/workspaces/{ws_id}/archive?archived=true")
    assert arch.status_code == 200
    assert arch.json()["is_archived"] is True

    active_ids = {w["id"] for w in client.get("/api/v1/workspaces").json()}
    all_ids = {w["id"] for w in client.get("/api/v1/workspaces?include_archived=true").json()}
    assert ws_id not in active_ids
    assert ws_id in all_ids

    client.delete(f"/api/v1/workspaces/{ws_id}")
    client.delete(f"/api/v1/workspaces/{dup_id}")


def test_edge_validation_and_semantic_fields():
    ws_id = client.post("/api/v1/workspaces", json={"name": "Edge Validation WS"}).json()["id"]
    try:
        n1 = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={"node_type": "question", "title": "Does GBDT reduce MAE?"},
        ).json()["id"]
        n2 = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={"node_type": "hypothesis", "title": "GBDT reduces MAE vs Ridge"},
        ).json()["id"]

        self_loop = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/edges",
            json={"source": n1, "target": n1, "label": "supports"},
        )
        assert self_loop.status_code == 422

        e1 = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/edges",
            json={"source": n1, "target": n2, "label": "motivates", "rationale": "Question leads to hypothesis"},
        )
        assert e1.status_code == 201
        assert e1.json()["rationale"] == "Question leads to hypothesis"

        dup_edge = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/edges",
            json={"source": n1, "target": n2, "label": "motivates"},
        )
        assert dup_edge.status_code == 409
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")


def test_pdf_dedup_scanned_rejection_business_classification_and_reader_qa(monkeypatch):
    monkeypatch.setenv('RESEARCHOS_OWNER_TOKEN', 'document-test-owner')
    ws_id = client.post(
        "/api/v1/workspaces",
        json={"name": "Doc Intelligence Batch 1", "description": "Electricity demand forecasting"},
    ).json()["id"]
    try:
        # 1. Scanned / empty PDF rejected with 422
        empty_pdf = _make_pdf([""])
        scan_res = client.post(
            f"/api/v1/workspaces/{ws_id}/papers/upload",
            files={"file": ("scanned.pdf", io.BytesIO(empty_pdf), "application/pdf")},
        )
        assert scan_res.status_code == 422

        # 2. Scientific paper upload + duplicate detection
        sci_pdf = _make_pdf([
            "Gradient Boosting for Grid Load\nAbstract\nWe investigate whether gradient boosting improves electricity demand prediction using historical demand.",
            "Section 3 Findings\nWe demonstrate that weather temperature features improve peak load forecasting accuracy by 42% under chronological holdout.",
        ])
        up1 = client.post(
            f"/api/v1/workspaces/{ws_id}/papers/upload",
            files={"file": ("grid_load.pdf", io.BytesIO(sci_pdf), "application/pdf")},
        )
        assert up1.status_code == 201
        d1 = up1.json()
        assert d1["is_duplicate"] is False
        assert d1["page_count"] == 2
        assert d1["document_classification"] == "research_paper"
        assert d1["question_node_id"] is not None

        # Re-upload same bytes -> reused without duplicate nodes
        up2 = client.post(
            f"/api/v1/workspaces/{ws_id}/papers/upload",
            files={"file": ("grid_load_copy.pdf", io.BytesIO(sci_pdf), "application/pdf")},
        )
        assert up2.status_code == 201
        d2 = up2.json()
        assert d2["is_duplicate"] is True
        assert d2["id"] == d1["id"]
        assert d2["paper_node_id"] == d1["paper_node_id"]

        # 3. Business document PDF does NOT invent a scientific question node
        biz_pdf = _make_pdf([
            "ACME LOGISTICS PRIVATE LIMITED\nCompany incorporation certificate and quarterly revenue GST tax filing summary for FY 2025.",
        ])
        biz_res = client.post(
            f"/api/v1/workspaces/{ws_id}/papers/upload",
            files={"file": ("acme_gst.pdf", io.BytesIO(biz_pdf), "application/pdf")},
        )
        assert biz_res.status_code == 201
        assert biz_res.json()["document_classification"] == "business_document"
        assert biz_res.json()["question_node_id"] is None

        # 4. Full-text analysis and page-mapped fact extraction
        paper_node_id = d1["paper_node_id"]
        ana = client.post(f"/api/v1/workspaces/{ws_id}/papers/{paper_node_id}/analyze")
        assert ana.status_code == 200
        assert "Page 1" in ana.json()["analysis"]["page_references"][0]

        preview = client.post(
            f"/api/v1/workspaces/{ws_id}/papers/{paper_node_id}/extract-facts",
            json={"apply": False},
        )
        assert preview.status_code == 200
        facts = preview.json()["proposed_facts"]
        assert len(facts) >= 2
        assert any(f["page_reference"] == "Page 2" for f in facts)

        apply_one = client.post(
            f"/api/v1/workspaces/{ws_id}/papers/{paper_node_id}/extract-facts",
            json={"apply": True, "selected_facts": [facts[0]]},
        )
        assert apply_one.status_code == 200
        assert apply_one.json()["created_count"] == 1

        # 5. Embedded PDF file serving, reader highlights, and grounded Q&A
        pdf_file = client.get(f"/api/v1/workspaces/{ws_id}/papers/{d1['id']}/file", headers={'Authorization': 'Bearer document-test-owner'})
        assert pdf_file.status_code == 200
        assert pdf_file.headers["content-type"].startswith("application/pdf")

        reader = client.get(f"/api/v1/workspaces/{ws_id}/papers/{paper_node_id}/reader")
        assert reader.status_code == 200
        rdata = reader.json()
        assert rdata["has_pdf"] is True
        assert rdata["page_count"] == 2
        assert len(rdata["highlights"]) == 1

        qa_ok = client.post(
            f"/api/v1/workspaces/{ws_id}/papers/{paper_node_id}/ask",
            json={"question": "How do weather temperature features affect peak load forecasting accuracy?"},
        )
        assert qa_ok.status_code == 200
        assert qa_ok.json()["supported"] is True
        assert len(qa_ok.json()["citations"]) >= 1

        qa_unsup = client.post(
            f"/api/v1/workspaces/{ws_id}/papers/{paper_node_id}/ask",
            json={"question": "What is the orbital eccentricity of Jupiter's moon Europa?"},
        )
        assert qa_unsup.status_code == 200
        assert qa_unsup.json()["supported"] is False
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")
