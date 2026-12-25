import base64, io, json, re
from pathlib import Path
from pypdf import PdfReader

# Day 1 baseline: keyword rules. On day 2 the model replaces classify().
RULES = {
    "Deposit": (r"deposit", r"forfeit|non[- ]refundable|deduct", "Ask for a list of allowed deductions and a refund date."),
    "Lock-in": (r"lock[- ]?in", r"entire|remaining|forfeit", "Leaving early could cost you a lot. Ask for a shorter lock-in."),
    "Notice period": (r"notice", r"without (any )?notice|immediate|(two|three|2|3) months", "Ask for equal notice for both sides."),
    "Rent increase": (r"(increase|escalat|enhance)\w*", r"discretion|any time|(1[1-9]|[2-9]\d) ?%", "Ask for a fixed yearly percentage."),
    "Maintenance": (r"maintenance|repair", r"all repairs|structural|entirely", "Structural repairs are usually worth negotiating."),
    "Termination": (r"terminat|evict|vacate", r"sole discretion|without (any )?(reason|notice)|immediate", "Ask for written reasons and time to fix a breach."),
}

def split_clauses(text):
    parts = re.split(r"\n\s*(?=\d{1,2}[.)]\s)|\n\s*\n", text)
    return [" ".join(p.split()) for p in parts if len(p.split()) >= 5]

def classify(clause):
    low = clause.lower()
    for name, (topic, risky, tip) in RULES.items():
        if re.search(topic, low):
            bad = bool(re.search(risky, low))
            return {"type": name, "risk": "high" if bad else "check",
                    "tip": tip if bad else "No warning words found. Read it yourself too."}
    return {"type": "Other", "risk": "none", "tip": "Not one of the 6 clause types checked."}

def reply(code, body, kind="application/json"):
    return {"statusCode": code, "headers": {"content-type": kind}, "body": body}

def handler(event, context):
    if event.get("requestContext", {}).get("http", {}).get("method") != "POST":
        return reply(200, (Path(__file__).parent / "index.html").read_text("utf-8"), "text/html; charset=utf-8")
    try:
        raw = event.get("body") or "{}"
        if event.get("isBase64Encoded"):
            raw = base64.b64decode(raw)
        data = json.loads(raw)
        text = data.get("text", "")
        if data.get("pdf"):
            pdf = PdfReader(io.BytesIO(base64.b64decode(data["pdf"])))
            text = "\n".join(p.extract_text() or "" for p in pdf.pages)
    except Exception:
        return reply(400, json.dumps({"error": "Could not read that file. Try a text PDF."}))
    clauses = [{"text": c, **classify(c)} for c in split_clauses(text)]
    if not clauses:
        return reply(400, json.dumps({"error": "No clauses found. Scanned PDFs are not supported yet."}))
    return reply(200, json.dumps({"clauses": clauses}))
