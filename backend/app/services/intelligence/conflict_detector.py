import uuid
import re
from typing import List, Dict, Any, Optional, Tuple
from sqlalchemy.orm import Session
from app.models.paper import Paper
from app.models.intelligence import EvidenceConflict


class ConflictDetectorService:
    """Analyzes claims across multiple research papers to identify genuine contradictions,
    methodological divergences, and conditional discrepancies.
    """

    OPPOSING_TERMS = [
        ("outperform", "underperform"),
        ("increase", "decrease"),
        ("reduce", "increase"),
        ("improve", "degrade"),
        ("improve", "worsen"),
        ("superior", "inferior"),
        ("linear", "sublinear"),
        ("benefit", "hinder"),
        ("robust", "fragile"),
        ("robust", "brittle"),
        ("effective", "ineffective"),
        ("higher", "lower"),
        ("faster", "slower"),
        ("positive", "negative"),
    ]

    @staticmethod
    def _extract_domain_keywords(text: str) -> List[str]:
        words = re.findall(r'\b[a-zA-Z]{4,}\b', text.lower())
        stopwords = {"this", "that", "with", "from", "were", "been", "have", "more", "then", "than", "their"}
        return [w for w in words if w not in stopwords]

    @staticmethod
    def _detect_directional_opposition(text_a: str, text_b: str) -> Optional[Tuple[str, str]]:
        a_low = text_a.lower()
        b_low = text_b.lower()
        for pos, neg in ConflictDetectorService.OPPOSING_TERMS:
            if (pos in a_low and neg in b_low) or (neg in a_low and pos in b_low):
                return (pos, neg)
        return None

    @classmethod
    def analyze_workspace_claims(cls, workspace_id: str, db: Session) -> List[EvidenceConflict]:
        """Scans all ingested papers in the workspace, compares extracted claims pairwise,
        and generates or refreshes detected evidence conflicts.
        """
        papers = db.query(Paper).filter(Paper.workspace_id == workspace_id).all()

        # Collect claims with source paper metadata
        all_claims = []
        for p in papers:
            meta = p.metadata_info or {}
            claims = meta.get("key_claims", [])
            for c in claims:
                all_claims.append({
                    "paper_id": str(p.id),
                    "paper_title": p.title,
                    "paper_method": meta.get("method", "Standard empirical evaluation"),
                    "paper_dataset": meta.get("dataset", "Benchmark dataset"),
                    "claim_id": c.get("id", f"c-{uuid.uuid4().hex[:6]}"),
                    "claim_text": c.get("claim", ""),
                    "source_ref": c.get("source_reference", f"Paper: {p.title[:40]}"),
                    "excerpt": c.get("excerpt", ""),
                })

        if len(all_claims) < 2:
            from app.models.canvas import CanvasNode
            canvas_docs = db.query(CanvasNode).filter(
                CanvasNode.workspace_id == workspace_id,
                CanvasNode.node_type.in_(["paper", "evidence"]),
            ).all()
            for n in canvas_docs:
                if n.summary:
                    meta = n.node_metadata or {}
                    all_claims.append({
                        "paper_id": str(n.id),
                        "paper_title": n.title,
                        "paper_method": meta.get("method", n.node_type.title()),
                        "paper_dataset": meta.get("dataset", "Workspace benchmark"),
                        "claim_id": str(n.id),
                        "claim_text": n.summary,
                        "source_ref": n.source or n.title[:40],
                        "excerpt": n.summary,
                    })

        # Pairwise comparison
        conflicts_to_persist = []
        existing_conflicts = db.query(EvidenceConflict).filter(EvidenceConflict.workspace_id == workspace_id).all()
        existing_pairs = {(ec.claim_a_id, ec.claim_b_id) for ec in existing_conflicts}

        for i in range(len(all_claims)):
            for j in range(i + 1, len(all_claims)):
                c1 = all_claims[i]
                c2 = all_claims[j]

                # Check if pair already analyzed
                if (c1["claim_id"], c2["claim_id"]) in existing_pairs or (c2["claim_id"], c1["claim_id"]) in existing_pairs:
                    continue

                # Check topic overlap
                words1 = set(cls._extract_domain_keywords(c1["claim_text"]))
                words2 = set(cls._extract_domain_keywords(c2["claim_text"]))
                common_topics = words1.intersection(words2)

                # Look for directional polarity opposition
                opposition = cls._detect_directional_opposition(c1["claim_text"], c2["claim_text"])

                # Determine if potential conflict exists
                is_potential_conflict = False
                severity = "conditional_discrepancy"
                conflict_reason = ""

                # Context condition comparison
                condition_comparison = {
                    "dataset_a": c1["paper_dataset"],
                    "dataset_b": c2["paper_dataset"],
                    "method_a": c1["paper_method"],
                    "method_b": c2["paper_method"],
                    "differing_conditions": "",
                }

                if opposition and len(common_topics) >= 1:
                    # Directional opposition on overlapping topic
                    is_potential_conflict = True
                    term_a, term_b = opposition

                    # RULE: Do not label as direct contradiction if datasets or conditions differ!
                    if c1["paper_dataset"].lower() != c2["paper_dataset"].lower():
                        severity = "conditional_discrepancy"
                        condition_comparison["differing_conditions"] = (
                            f"Evaluated on different datasets: '{c1['paper_dataset']}' vs '{c2['paper_dataset']}'."
                        )
                        conflict_reason = (
                            f"Claims show divergent directional conclusions ('{term_a}' vs '{term_b}') on shared topic ({', '.join(list(common_topics)[:3])}). "
                            f"However, because evaluations took place on disparate benchmarks ({c1['paper_dataset']} vs {c2['paper_dataset']}), "
                            f"this reflects domain distribution sensitivity rather than an irreconcilable empirical contradiction."
                        )
                    elif c1["paper_method"].lower() != c2["paper_method"].lower():
                        severity = "methodological_divergence"
                        condition_comparison["differing_conditions"] = (
                            f"Evaluated with different methodologies: '{c1['paper_method']}' vs '{c2['paper_method']}'."
                        )
                        conflict_reason = (
                            f"Claims disagree ('{term_a}' vs '{term_b}') under distinct experimental regimes. "
                            f"Methodological inductive biases ({c1['paper_method']} vs {c2['paper_method']}) likely account for the divergent behavior."
                        )
                    else:
                        severity = "direct_contradiction"
                        condition_comparison["differing_conditions"] = "Identical or highly comparable evaluation conditions."
                        conflict_reason = (
                            f"Direct empirical contradiction detected: Claim A asserts '{term_a}' while Claim B asserts '{term_b}' "
                            f"under matching datasets ({c1['paper_dataset']}) and baseline methodology."
                        )

                elif len(common_topics) >= 3 and c1["paper_dataset"].lower() != c2["paper_dataset"].lower():
                    # Substantial subject overlap but differing datasets
                    is_potential_conflict = True
                    severity = "conditional_discrepancy"
                    condition_comparison["differing_conditions"] = f"Tested on different datasets/benchmarks ({c1['paper_dataset']} vs {c2['paper_dataset']})."
                    conflict_reason = (
                        f"Both claims analyze {', '.join(list(common_topics)[:3])}, but report differing behavioral properties "
                        f"across distinct data environments ({c1['paper_dataset']} vs {c2['paper_dataset']})."
                    )

                if is_potential_conflict:
                    conflict_id = f"conf-{uuid.uuid4().hex[:10]}"
                    conflict_record = EvidenceConflict(
                        id=conflict_id,
                        workspace_id=workspace_id,
                        claim_a_id=c1["claim_id"],
                        claim_b_id=c2["claim_id"],
                        paper_a_id=c1["paper_id"],
                        paper_b_id=c2["paper_id"],
                        claim_a_text=c1["claim_text"],
                        claim_b_text=c2["claim_text"],
                        excerpt_a=c1["excerpt"] or f"Extracted from {c1['paper_title']}",
                        excerpt_b=c2["excerpt"] or f"Extracted from {c2['paper_title']}",
                        source_a=f"{c1['paper_title']} ({c1['source_ref']})",
                        source_b=f"{c2['paper_title']} ({c2['source_ref']})",
                        condition_comparison=condition_comparison,
                        conflict_explanation=conflict_reason,
                        severity=severity,
                        status="detected",
                        researcher_notes=None,
                    )
                    db.add(conflict_record)
                    conflicts_to_persist.append(conflict_record)
                    existing_pairs.add((c1["claim_id"], c2["claim_id"]))

        if conflicts_to_persist:
            db.commit()
            for c in conflicts_to_persist:
                db.refresh(c)

        return db.query(EvidenceConflict).filter(EvidenceConflict.workspace_id == workspace_id).order_by(EvidenceConflict.created_at.desc()).all()

    @staticmethod
    def update_conflict_status(
        workspace_id: str,
        conflict_id: str,
        status: str,
        notes: Optional[str],
        explanation: Optional[str],
        db: Session,
    ) -> Optional[EvidenceConflict]:
        conflict = db.query(EvidenceConflict).filter(
            EvidenceConflict.workspace_id == workspace_id,
            EvidenceConflict.id == conflict_id,
        ).first()

        if not conflict:
            return None

        conflict.status = status
        if notes is not None:
            conflict.researcher_notes = notes
        if explanation is not None:
            conflict.conflict_explanation = explanation

        db.commit()
        db.refresh(conflict)
        return conflict
