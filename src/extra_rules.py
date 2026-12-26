"""Phase 3 basic heuristic rule checks for late fees, owner entry, and guest restrictions.

These checks are keyword-based heuristics and are NOT part of the DistilBERT v2 model
or the validated 6-category rules.py classifier. Every finding is explicitly marked
with model_tested=False so users can distinguish heuristics from model output.
"""

import re

EXTRA_RULE_DISCLAIMER = (
    "Basic keyword checks for late fees, owner entry, and guest restrictions. "
    "These checks are not model-tested and may miss clauses or flag benign wording."
)

NOT_MODEL_TESTED_LABEL = "Basic rule check — not model-tested"

_LATE_FEE_CONTEXT_RE = re.compile(
    r"\b(?:late\s+(?:fee|payment|rent|charge)|delay(?:ed)?\s+(?:in\s+)?(?:rent|payment)|"
    r"rent\s+is\s+delayed|overdue\s+(?:rent|amount|payment)|default\s+in\s+payment)\b",
    re.IGNORECASE,
)
_LATE_FEE_PENALTY_RE = re.compile(
    r"\b(?:penalt(?:y|ies)|fine|fee|interest|charge|surcharge)\b",
    re.IGNORECASE,
)
_LATE_FEE_CAUTION_RE = re.compile(
    r"\b(?:per\s+day|each\s+day|every\s+day|daily|without\s+(?:any\s+)?(?:maximum|limit|cap)|"
    r"no\s+(?:maximum|limit|cap)|compound(?:ed|ing)?|uncapped)\b",
    re.IGNORECASE,
)

_OWNER_ENTRY_RE = re.compile(
    r"\b(?:(?:licensor|landlord|owner)\s+(?:shall\s+|may\s+|can\s+)?(?:retain\s+a\s+key|keep\s+a\s+key|"
    r"enter|inspect|visit|access)|"
    r"entry\s+by\s+(?:the\s+)?(?:owner|landlord|licensor)|"
    r"retain\s+(?:a\s+)?(?:duplicate\s+)?key|"
    r"enter\s+the\s+premises|inspect\s+the\s+premises)\b",
    re.IGNORECASE,
)
_OWNER_ENTRY_CAUTION_RE = re.compile(
    r"\b(?:without\s+(?:any\s+)?(?:prior\s+)?(?:notice|informing|permission|consent|approval)|"
    r"any\s*time(?:\s+of\s+(?:the\s+)?day\s+or\s+night)?|unannounced|"
    r"retain\s+(?:a\s+)?(?:duplicate\s+)?key|keep\s+(?:a\s+)?(?:duplicate\s+)?key|"
    r"sole\s+discretion|no\s+notice)\b",
    re.IGNORECASE,
)
_OWNER_ENTRY_NOTICE_RE = re.compile(
    r"\b(?:(?:twenty\s+four|24|48|forty\s+eight)\s+hours?(?:'|\s)?\s*(?:prior\s+|advance\s+)?notice|"
    r"prior\s+(?:written\s+)?notice|advance\s+notice|reasonable\s+notice)\b",
    re.IGNORECASE,
)

_GUEST_CONTEXT_RE = re.compile(
    r"\b(?:guest(?:s)?|visitor(?:s)?|relative(?:s)?\s+(?:shall|may|can|stay)|overnight\s+(?:stay|guest|visitor))\b",
    re.IGNORECASE,
)
_GUEST_CAUTION_RE = re.compile(
    r"\b(?:no\s+(?:guest|visitor|relative)|prohibit(?:ed)?|not\s+allow(?:ed)?|banned|"
    r"prior\s+(?:written\s+)?(?:approval|permission|consent)|without\s+(?:prior\s+)?(?:approval|permission|consent)|"
    r"curfew|restrict(?:ed|ion)?|shall\s+not\s+stay\s+overnight|overnight)\b",
    re.IGNORECASE,
)


def _excerpt(text: str, limit: int = 220) -> str:
    clean = " ".join((text or "").split())
    if len(clean) <= limit:
        return clean
    return clean[: limit - 1].rstrip() + "…"


def run_extra_rule_checks(clauses: list[str]) -> list[dict]:
    """Run basic, non-model-tested keyword checks across analyzed clauses."""
    findings: list[dict] = []

    for idx, raw_text in enumerate(clauses, start=1):
        text = " ".join((raw_text or "").split())
        if not text:
            continue

        # 1. Late fees
        if _LATE_FEE_CONTEXT_RE.search(text) and _LATE_FEE_PENALTY_RE.search(text):
            is_caution = bool(_LATE_FEE_CAUTION_RE.search(text))
            findings.append(
                {
                    "id": f"late_fee_{idx}",
                    "category": "late_fee",
                    "label": "Late fees",
                    "clause_number": idx,
                    "severity": "caution" if is_caution else "info",
                    "model_tested": False,
                    "source": "basic_rule_check",
                    "status_label": NOT_MODEL_TESTED_LABEL,
                    "excerpt": _excerpt(text),
                    "note": (
                        "Mentions a daily or uncapped late-payment penalty. Check how quickly charges can add up."
                        if is_caution
                        else "Mentions a late-payment fee or penalty. Check the exact amount, grace period, and cap."
                    ),
                    "ask_for": (
                        "Ask for a reasonable grace period (for example, 5–7 days) and a written maximum cap on late fees."
                    ),
                }
            )

        # 2. Owner entry
        if _OWNER_ENTRY_RE.search(text):
            is_caution = bool(_OWNER_ENTRY_CAUTION_RE.search(text))
            has_notice = bool(_OWNER_ENTRY_NOTICE_RE.search(text))
            if is_caution:
                note = "Mentions key retention or entering without advance notice. Check your privacy and entry boundaries."
            elif has_notice:
                note = "Mentions landlord inspection or entry with advance notice. Confirm the notice window and allowed hours."
            else:
                note = "Mentions landlord entry or inspection without clear notice wording detected by this basic check."
            findings.append(
                {
                    "id": f"owner_entry_{idx}",
                    "category": "owner_entry",
                    "label": "Owner entry",
                    "clause_number": idx,
                    "severity": "caution" if (is_caution or not has_notice) else "info",
                    "model_tested": False,
                    "source": "basic_rule_check",
                    "status_label": NOT_MODEL_TESTED_LABEL,
                    "excerpt": _excerpt(text),
                    "note": note,
                    "ask_for": (
                        "Ask for at least 24 hours' written notice before entry, reasonable daytime hours, "
                        "and clear emergency-only exceptions."
                    ),
                }
            )

        # 3. Guest restrictions
        if _GUEST_CONTEXT_RE.search(text):
            is_caution = bool(_GUEST_CAUTION_RE.search(text))
            findings.append(
                {
                    "id": f"guest_restrictions_{idx}",
                    "category": "guest_restrictions",
                    "label": "Guest restrictions",
                    "clause_number": idx,
                    "severity": "caution" if is_caution else "info",
                    "model_tested": False,
                    "source": "basic_rule_check",
                    "status_label": NOT_MODEL_TESTED_LABEL,
                    "excerpt": _excerpt(text),
                    "note": (
                        "Appears to restrict visitors, overnight stays, or require prior approval for guests."
                        if is_caution
                        else "Mentions guests or visitors. Confirm whether any restrictions apply."
                    ),
                    "ask_for": (
                        "Ask to clarify reasonable short-term family or guest visits in writing without needing prior approval."
                    ),
                }
            )

    # Show stronger cautions first, then by clause number.
    findings.sort(key=lambda item: (0 if item["severity"] == "caution" else 1, item["clause_number"]))
    return findings
