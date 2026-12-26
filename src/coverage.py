"""Heuristic topic coverage check for residential rent agreements (Phase 1).

Reports whether key tenancy topics were found or "not found in the text we read".
Does NOT modify or retrain the DistilBERT classifier or rules.py.
"""

import re

NOT_FOUND_LABEL = "not found in the text we read"

# (id, label, check_fn(low_text), practical_note)
def _has_deposit_amount(low: str) -> bool:
    if not re.search(r"\b(security\s+)?deposit\b", low):
        return False
    return bool(
        re.search(r"(₹|\brs\.?|\binr\b|\brupees?\b|\blakhs?\b|\b\d{3,}|\b(?:one|two|three|four|five|six|1|2|3|4|5|6)\s+months?)", low)
    )


def _has_refund_timeline(low: str) -> bool:
    if not re.search(r"\b(refund\w*|return\w*|repay\w*)\b", low):
        return False
    return bool(
        re.search(
            r"\b(within|days?|weeks?|months?|after\s+vacat\w*|on\s+vacat\w*|upon\s+(?:vacat|expir|terminat)\w*|deadline|immediately|time\s*line|period)\b",
            low,
        )
    )


TOPICS = (
    (
        "deposit_amount",
        "Deposit amount",
        _has_deposit_amount,
        "Confirm the exact security deposit amount in writing.",
    ),
    (
        "refund_timeline",
        "Refund timeline",
        _has_refund_timeline,
        "Check when your deposit must be returned after moving out.",
    ),
    (
        "notice_period",
        "Notice period",
        lambda low: bool(re.search(r"\bnotice\b", low)),
        "Confirm how much advance written notice either side must give.",
    ),
    (
        "lock_in",
        "Lock-in",
        lambda low: bool(re.search(r"\block[- ]?in\b|\bminimum\s+(?:stay|tenure|period|term)\b", low)),
        "Check whether there is a lock-in period or early-exit charge.",
    ),
    (
        "rent_increase",
        "Rent increase",
        lambda low: bool(
            re.search(
                r"\b(?:rent\s+(?:increase|revision|escalat\w*|hike|enhance\w*)|(?:increase|escalat\w*|revis\w*|enhance\w*)\s+(?:the\s+)?(?:monthly\s+)?rent)\b",
                low,
            )
        ),
        "Check if and by how much rent can change during or after the term.",
    ),
    (
        "repairs",
        "Repairs",
        lambda low: bool(
            re.search(
                r"\b(?:repair\w*|maintenance|upkeep|plumbing|seepage|structural|electrical\s+wiring)\b",
                low,
            )
        ),
        "Check who pays for routine upkeep vs. major or structural repairs.",
    ),
    (
        "termination",
        "Termination",
        lambda low: bool(
            re.search(
                r"\b(?:terminat\w*|evict\w*|cancel\w*\s+(?:this\s+)?(?:agreement|license|lease)|end\s+this\s+agreement)\b",
                low,
            )
        ),
        "Check the grounds and notice required to end the agreement.",
    ),
)


def check_topic_coverage(text: str) -> list[dict]:
    """Return coverage status for each important residential rent topic."""
    low = (text or "").lower()
    results = []
    for topic_id, label, matcher, note in TOPICS:
        found = bool(matcher(low))
        results.append(
            {
                "id": topic_id,
                "label": label,
                "found": found,
                "status": "found" if found else NOT_FOUND_LABEL,
                "note": note,
            }
        )
    return results
