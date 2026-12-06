import io
import pytest
import pymupdf
from fastapi.testclient import TestClient
from app.main import app
from app.services.paper_analyst import PaperAnalystService

client = TestClient(app)


def create_sample_pdf_bytes() -> bytes:
    """Generate a sample research paper PDF using PyMuPDF in memory."""
    doc = pymupdf.open()
    page = doc.new_page()

    text = """Adaptive Gradient Optimization on CPU Architectures
Alex Rivera, Maria Santos

Abstract
Modern deep learning workloads are increasingly deployed on resource-constrained CPU environments.
We investigate how adaptive gradient methods behave under restricted thread allocations.
Our empirical results show that vectorized cache partitioning substantially reduces latency floor by 34%.

1. Introduction
How do adaptive gradient optimizers behave when memory bandwidth becomes the primary bottleneck?
We investigate whether cache-aware tiling mitigates throughput degradation on multi-core systems.

2. Methodology
We propose a lightweight cache-blocked optimizer pipeline evaluated across multi-threaded CPU clusters.
The algorithmic implementation isolates L2/L3 cache lines during backward passes.

3. Results and Empirical Findings
We demonstrate that adaptive gradient tiling outperforms baseline implementations by 1.8x.
Our findings indicate that memory bus contention is the dominant factor in CPU throughput.
Furthermore, we find that INT8 quantization maintains numerical stability across all benchmark tasks.

4. Limitations
A limitation of our study is that tests were executed exclusively on x86-64 architectures.
Future work should evaluate ARM and RISC-V microarchitectures.
"""
    page.insert_text((50, 72), text, fontsize=11)
    
    # Add page 2 with additional claim
    page2 = doc.new_page()
    page2_text = """5. Discussion and Extended Analysis
We show that memory bandwidth saturation bounds peak throughput regardless of core count.
We find that thread affinity pinning prevents cache eviction.
"""
    page2.insert_text((50, 72), page2_text, fontsize=11)

    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def test_pdf_upload_and_structured_analysis():
    # 1. Create a workspace
    ws_res = client.post("/api/v1/workspaces", json={"name": "Paper Ingestion Test WS"})
    assert ws_res.status_code == 201
    ws_id = ws_res.json()["id"]

    # 2. Upload sample PDF
    pdf_bytes = create_sample_pdf_bytes()
    files = {"file": ("adaptive_grad_cpu.pdf", io.BytesIO(pdf_bytes), "application/pdf")}
    upload_res = client.post(f"/api/v1/workspaces/{ws_id}/papers/upload", files=files)
    assert upload_res.status_code == 201
    data = upload_res.json()

    # 3. Verify extracted metadata & analysis structure
    assert "Adaptive Gradient Optimization" in data["title"]
    assert "analysis" in data
    analysis = data["analysis"]
    assert analysis["pages_count"] == 2
    assert "research_question" in analysis
    assert len(analysis["research_question"]) > 10
    assert len(analysis["main_findings"]) >= 1
    assert "method" in analysis
    assert len(analysis["limitations"]) >= 1
    assert analysis["analysis_mode"] == "basic_extraction"
    assert "no external llm" in analysis["disclaimer"].lower()

    # 4. Verify Key Claims with Source References
    claims = analysis["key_claims"]
    assert len(claims) >= 1
    first_claim = claims[0]
    assert "claim" in first_claim
    assert "Page" in first_claim["source_reference"]
    assert "excerpt" in first_claim

    # 5. Verify Paper & Question Nodes exist in SQLite canvas graph
    graph_res = client.get(f"/api/v1/workspaces/{ws_id}/graph")
    assert graph_res.status_code == 200
    graph = graph_res.json()
    paper_node = next(n for n in graph["nodes"] if n["id"] == data["paper_node_id"])
    question_node = next(n for n in graph["nodes"] if n["id"] == data["question_node_id"])
    assert paper_node["node_type"] == "paper"
    assert question_node["node_type"] == "question"
    
    # Verify connecting edge
    edge = next(e for e in graph["edges"] if e["source"] == paper_node["id"] and e["target"] == question_node["id"])
    assert edge["label"] == "motivates"

    # 6. Test Converting Extracted Claim to Canvas Node
    claim_payload = {
        "claim_id": first_claim["id"],
        "claim_text": first_claim["claim"],
        "source_reference": first_claim["source_reference"],
        "target_node_type": "hypothesis",
    }
    claim_res = client.post(
        f"/api/v1/workspaces/{ws_id}/papers/{data['id']}/claim-to-node",
        json=claim_payload
    )
    assert claim_res.status_code == 201
    claim_node_info = claim_res.json()
    assert claim_node_info["node_type"] == "hypothesis"

    # Verify claim node was added to graph
    graph_res2 = client.get(f"/api/v1/workspaces/{ws_id}/graph")
    claim_node = next(n for n in graph_res2.json()["nodes"] if n["id"] == claim_node_info["node_id"])
    assert claim_node["node_type"] == "hypothesis"
    assert claim_node["source"] == first_claim["source_reference"]

    # Cleanup test workspace
    client.delete(f"/api/v1/workspaces/{ws_id}")


@pytest.mark.parametrize("source", ["upload", "url"])
def test_import_paper_links_to_an_existing_question(source, monkeypatch):
    workspace = client.post("/api/v1/workspaces", json={"name": "Linked evidence"}).json()
    base_url = f"/api/v1/workspaces/{workspace['id']}"
    question = client.post(f"{base_url}/graph/nodes", json={
        "node_type": "question", "title": "Does cache tiling reduce CPU latency?",
    }).json()
    pdf_bytes = create_sample_pdf_bytes()
    if source == "url":
        monkeypatch.setattr(PaperAnalystService, "analyze_paper_url", lambda _: (
            PaperAnalystService.analyze_pdf_bytes(pdf_bytes, "linked_evidence.pdf")
        ))

    def import_paper(question_id):
        if source == "upload":
            return client.post(
                f"{base_url}/papers/upload", data={"question_id": question_id},
                files={"file": ("linked_evidence.pdf", pdf_bytes, "application/pdf")},
            )
        return client.post(
            f"{base_url}/papers/url",
            json={"url": "https://example.com/linked_evidence.pdf", "question_id": question_id},
        )

    try:
        assert import_paper("missing-question").status_code == 404
        response = import_paper(question["id"])
        assert response.status_code == 201
        paper = response.json()
        assert paper["question_node_id"] == question["id"]

        graph = client.get(f"{base_url}/graph").json()
        assert {node["id"] for node in graph["nodes"]} == {paper["paper_node_id"], question["id"]}
        assert [(edge["source"], edge["target"], edge["label"]) for edge in graph["edges"]] == [
            (paper["paper_node_id"], question["id"], "informs"),
        ]
        bundle = client.get(f"{base_url}/share/bundle").json()
        assert [item["title"] for item in bundle["papers"]] == [paper["title"]]
    finally:
        client.delete(base_url)
