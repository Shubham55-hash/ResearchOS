"""Local lexical organization. Similarity is not evidence of scientific agreement."""
import hashlib
import json
import uuid
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from app.models.canvas import CanvasNode, CanvasEdge
from app.models.organization import OrganizationSuggestion
from app.models.paper import Paper


def searchable_text(node, paper=None):
    metadata = {k: v for k, v in (node.node_metadata or {}).items()
                if k not in {"run_id", "paper_id", "local_pdf_path"}}
    parts = [node.title, node.summary or "", node.source or "", json.dumps(metadata, ensure_ascii=False)]
    if paper:
        parts.extend([paper.abstract or "", json.dumps(paper.metadata_info or {}, ensure_ascii=False)])
    return " ".join(parts)


def _infer_relationship_type(source, target) -> tuple[str, str]:
    """Infer a semantically meaningful relationship label and direction from node types and content."""
    st = (source.node_type or "").lower()
    tt = (target.node_type or "").lower()
    pair = (st, tt)
    if pair in {("paper", "evidence"), ("document", "evidence"), ("webpage", "evidence")}:
        return "provides", "Source document provides extracted evidence."
    if pair in {("evidence", "paper"), ("evidence", "document"), ("evidence", "webpage")}:
        return "derived_from", "Evidence was extracted from source document."
    if pair == ("question", "hypothesis"):
        return "motivates", "Research question motivates this testable hypothesis."
    if pair == ("hypothesis", "question"):
        return "addresses", "Hypothesis addresses this research question."
    if pair == ("evidence", "hypothesis"):
        return "supports", "Evidence relates directly to hypothesis variables."
    if pair == ("hypothesis", "evidence"):
        return "supported_by", "Hypothesis references this evidence."
    if pair == ("experiment", "hypothesis"):
        return "tests", "Experiment tests this hypothesis."
    if pair == ("experiment", "dataset"):
        return "uses", "Experiment evaluates on this dataset."
    if pair == ("experiment", "result"):
        return "produces", "Experiment produces measured result."
    if pair == ("fix", "failure"):
        return "resolves", "Fix addresses recorded failure."
    if pair == ("experiment", "experiment"):
        return "extends", "Experiment builds on prior experimental setup."
    return "related to", "Shared domain vocabulary across items."


def suggest_organization(workspace_id, db):
    nodes = db.query(CanvasNode).filter_by(workspace_id=workspace_id).order_by(CanvasNode.id).all()
    nodes = [n for n in nodes if n.node_type != "topic"]
    # Bound pairwise work on a laptop. Never silently discard the rest of a large workspace.
    if len(nodes) > 500:
        raise ValueError("Automatic organization supports up to 500 items per workspace.")
    if len(nodes) < 2:
        return []
    texts = [" ".join([n.title, n.summary or "", " ".join((n.node_metadata or {}).get("tags", []))]) for n in nodes]
    from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS
    extra_stops = {
        "private", "limited", "technologies", "sports", "pvt", "ltd", "inc", "llc",
        "corp", "company", "document", "report", "paper", "page", "section", "table",
        "figure", "abstract", "summary", "data", "study", "research", "analysis",
        "using", "based", "results", "new", "model", "method", "approach",
        "introduction", "conclusion", "proposed", "evaluated", "evaluation",
        "experiment", "experiments", "work", "paper", "shown", "show", "use", "used",
    }
    vectorizer = TfidfVectorizer(stop_words=list(ENGLISH_STOP_WORDS | extra_stops), max_features=5000, sublinear_tf=True)
    try:
        vectors = vectorizer.fit_transform(texts)
    except ValueError:  # No usable terms, e.g. punctuation-only or stopwords.
        return []
    terms = vectorizer.get_feature_names_out()
    similarities = cosine_similarity(vectors)
    existing = {s.fingerprint for s in db.query(OrganizationSuggestion).filter_by(workspace_id=workspace_id)}
    edges = db.query(CanvasEdge).filter_by(workspace_id=workspace_id).all()
    linked = {frozenset((e.source, e.target)) for e in edges}
    proposals = []
    groups = {n.id: {n.id} for n in nodes}

    def add(kind, ids, payload):
        fingerprint = hashlib.sha256(json.dumps([kind, sorted(ids)]).encode()).hexdigest()
        if fingerprint in existing:
            return
        item = OrganizationSuggestion(id=f"org-{uuid.uuid4().hex}", workspace_id=workspace_id,
            kind=kind, fingerprint=fingerprint, status="proposed", payload=payload)
        db.add(item)
        proposals.append(item)
        existing.add(fingerprint)

    for i, source in enumerate(nodes):
        src_cat = (source.node_metadata or {}).get("document_category")
        if src_cat in {"business_document", "unknown"}:
            continue
        for j in range(i + 1, len(nodes)):
            target = nodes[j]
            tgt_cat = (target.node_metadata or {}).get("document_category")
            if tgt_cat in {"business_document", "unknown"}:
                continue
            similarity = float(similarities[i, j])
            if similarity < 0.25:
                continue
            shared = vectors[i].multiply(vectors[j]).toarray()[0]
            keywords = [str(terms[k]) for k in shared.argsort()[::-1][:5] if shared[k] > 0]
            if not keywords:
                continue
            merged = groups[source.id] | groups[target.id]
            for member in merged:
                groups[member] = merged
            if frozenset((source.id, target.id)) not in linked:
                rel_label, rel_reason = _infer_relationship_type(source, target)
                add("relationship", [source.id, target.id], {
                    "source": source.id, "target": target.id, "node_ids": [source.id, target.id],
                    "title": f"{source.title} ↔ {target.title}", "relationship": rel_label,
                    "similarity": round(similarity, 4), "confidence": round(similarity, 4), "keywords": keywords,
                    "explanation": f"{rel_reason} Shared concepts: {', '.join(keywords)}. Review before accepting.",
                    "evidence": [{"node_id": n.id, "excerpt": (n.summary or n.title)[:250]} for n in [source, target]],
                })
    seen_groups = set()
    for group in groups.values():
        key = tuple(sorted(group))
        if len(group) < 2 or key in seen_groups:
            continue
        seen_groups.add(key)
        indexes = [i for i, n in enumerate(nodes) if n.id in group]
        weights = vectors[indexes].mean(axis=0).A1
        keywords = [str(terms[k]) for k in weights.argsort()[::-1][:5] if weights[k] > 0]
        if not keywords:
            continue
        pair_scores = [float(similarities[i, j]) for i in indexes for j in indexes if i < j]
        avg_sim = round(sum(pair_scores) / len(pair_scores), 4) if pair_scores else 0.0
        add("topic", group, {"title": " / ".join(keywords[:3]).title(), "node_ids": list(key),
            "keywords": keywords, "similarity": avg_sim, "confidence": avg_sim,
            "color": "teal", "explanation": "Suggested from shared scientific concepts. Review membership before accepting."})
    db.commit()
    return proposals
