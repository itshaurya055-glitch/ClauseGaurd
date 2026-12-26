"""Day 1 keyword-rule baseline kept separately for evaluation and fixed fallback tips."""

import re

# (topic_regex, risky_regex, fixed_tip)
RULES = {
    "Deposit": (
        r"deposit",
        r"forfeit|non[- ]refundable|deduct",
        "Ask for a list of allowed deductions and a refund date.",
    ),
    "Lock-in": (
        r"lock[- ]?in",
        r"entire|remaining|forfeit",
        "Leaving early could cost you a lot. Ask for a shorter lock-in.",
    ),
    "Notice period": (
        r"notice",
        r"without (any )?notice|immediate|(two|three|2|3) months",
        "Ask for equal notice for both sides.",
    ),
    "Rent increase": (
        r"(increase|escalat|enhance)\w*",
        r"discretion|any time|(1[1-9]|[2-9]\d) ?%",
        "Ask for a fixed yearly percentage.",
    ),
    "Maintenance": (
        r"maintenance|repair",
        r"all repairs|structural|entirely",
        "Structural repairs are usually worth negotiating.",
    ),
    "Termination": (
        r"terminat|evict|vacate",
        r"sole discretion|without (any )?(reason|notice)|immediate",
        "Ask for written reasons and time to fix a breach.",
    ),
}

FIXED_TIPS = {name: tip for name, (_, _, tip) in RULES.items()}
NORMAL_TIP = "No warning words found. Read it yourself too."
OTHER_TIP = "Not one of the 6 clause types checked."


def fixed_tip(clause_type: str, risk: str) -> str:
    if clause_type == "Other" or risk == "none":
        return OTHER_TIP
    if risk == "high":
        return FIXED_TIPS.get(clause_type, NORMAL_TIP)
    return NORMAL_TIP


def classify(clause: str) -> dict:
    """Check every matching clause type; if any match is high, return that one."""
    low = clause.lower()
    matches = []
    for name, (topic, risky, tip) in RULES.items():
        if re.search(topic, low):
            bad = bool(re.search(risky, low))
            matches.append(
                {
                    "type": name,
                    "risk": "high" if bad else "check",
                    "tip": tip if bad else NORMAL_TIP,
                }
            )
    for m in matches:
        if m["risk"] == "high":
            return m
    if matches:
        return matches[0]
    return {"type": "Other", "risk": "none", "tip": OTHER_TIP}
