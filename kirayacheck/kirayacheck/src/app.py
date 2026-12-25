import base64, io, json, os, re
from pathlib import Path
from pypdf import PdfReader

from agents import analyze_clause, has_llm_key
from model import load_threshold

MAX_TEXT_CHARS = int(os.environ.get("MAX_TEXT_CHARS", "50000"))
MAX_CLAUSES = int(os.environ.get("MAX_CLAUSES", "30"))
MAX_LLM_CLAUSES = int(os.environ.get("MAX_LLM_CLAUSES", "5"))
MAX_LLM_CALLS = int(os.environ.get("MAX_LLM_CALLS", "10"))


def split_clauses(text):
    parts = re.split(r"\n\s*(?=\d{1,2}[.)]\s)|\n\s*\n", text)
    return [" ".join(p.split()) for p in parts if len(p.split()) >= 5]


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

    if len(text) > MAX_TEXT_CHARS:
        text = text[:MAX_TEXT_CHARS]

    all_clauses = split_clauses(text)
    if not all_clauses:
        return reply(400, json.dumps({"error": "No clauses found. Scanned PDFs are not supported yet."}))

    total_clauses = len(all_clauses)
    selected = all_clauses[:MAX_CLAUSES]
    truncated = total_clauses > MAX_CLAUSES

    results = []
    llm_clauses_used = 0
    llm_calls_used = 0
    for c in selected:
        remaining_calls = MAX_LLM_CALLS - llm_calls_used
        allow_llm = (llm_clauses_used < MAX_LLM_CLAUSES) and (remaining_calls >= 2)
        res = analyze_clause(c, allow_llm=allow_llm, llm_calls_budget=remaining_calls)
        used = res.pop("llm_calls_used", 0)
        if used > 0:
            llm_clauses_used += 1
            llm_calls_used += used
        results.append({"text": c, **res})

    meta = {
        "total_clauses": total_clauses,
        "analyzed_clauses": len(selected),
        "truncated": truncated,
        "max_clauses": MAX_CLAUSES,
        "llm_enabled": has_llm_key(),
        "llm_clauses_used": llm_clauses_used,
        "llm_clauses_limit": MAX_LLM_CLAUSES,
        "llm_calls_used": llm_calls_used,
        "llm_calls_limit": MAX_LLM_CALLS,
        "confidence_threshold": load_threshold(),
    }
    return reply(200, json.dumps({"clauses": results, "meta": meta}))
