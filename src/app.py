import base64, io, json, os, re
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from pathlib import Path
from pypdf import PdfReader

from agents import (
    CallBudget,
    _format_output,
    classify_clause,
    explain_classified_clause,
    get_llm_explain_scope,
    get_llm_timeout,
    has_llm_key,
    should_explain_risk,
)
import auth
from coverage import check_topic_coverage
from demo_agreement import DEMO_AGREEMENT_TEXT
from extra_rules import EXTRA_RULE_DISCLAIMER, run_extra_rule_checks
from model import load_threshold
import qa_agent
import support

MAX_TEXT_CHARS = int(os.environ.get("MAX_TEXT_CHARS", "50000"))
MAX_CLAUSES = int(os.environ.get("MAX_CLAUSES", "30"))
MAX_LLM_CLAUSES = int(os.environ.get("MAX_LLM_CLAUSES", "10"))
MAX_LLM_CALLS = int(os.environ.get("MAX_LLM_CALLS", "20"))
MAX_LLM_WORKERS = int(os.environ.get("MAX_LLM_WORKERS", "5"))
MAX_REQUEST_LLM_SECONDS = float(os.environ.get("MAX_REQUEST_LLM_SECONDS", "60"))
LAMBDA_DEADLINE_BUFFER_S = float(os.environ.get("LAMBDA_DEADLINE_BUFFER_S", "10"))
_RISK_PRIORITY = {"high": 0, "needs_review": 1, "check": 2, "none": 3}


def _compute_llm_deadline_seconds(context) -> float:
    """Stay strictly within the remaining Lambda execution time (with a safety buffer)."""
    cap = max(0.0, MAX_REQUEST_LLM_SECONDS)
    if context is not None and hasattr(context, "get_remaining_time_in_millis"):
        try:
            rem_s = context.get_remaining_time_in_millis() / 1000.0
            cap = min(cap, max(0.0, rem_s - LAMBDA_DEADLINE_BUFFER_S))
        except Exception:
            pass
    return cap


def split_clauses(text):
    parts = re.split(r"\n\s*(?=\d{1,2}[.)]\s)|\n\s*\n", text)
    return [" ".join(p.split()) for p in parts if len(p.split()) >= 5]


def reply(code, body, kind="application/json", cookies=None):
    headers = {"content-type": kind, **auth.SECURITY_HEADERS}
    resp = {"statusCode": code, "headers": headers, "body": body}
    if cookies:
        resp["cookies"] = cookies
    return resp


def _analyze_text(text: str, allow_llm: bool, is_demo: bool = False, cookies=None, context=None) -> dict:
    if len(text) > MAX_TEXT_CHARS:
        text = text[:MAX_TEXT_CHARS]

    all_clauses = split_clauses(text)
    if not all_clauses:
        return reply(400, json.dumps({"error": "No clauses found. Scanned PDFs are not supported yet."}), cookies=cookies)

    total_clauses = len(all_clauses)
    selected = all_clauses[:MAX_CLAUSES]
    truncated = total_clauses > MAX_CLAUSES

    # Step 1: Classify all selected clauses sequentially (real local ONNX v2 + hybrid safety rules)
    classified = [classify_clause(c) for c in selected]
    formatted = [_format_output(st) for st in classified]

    # Step 2: Run LLM explanations in parallel only when allowed (never for unauthenticated /demo),
    # strictly bounded by a request-wide monotonic deadline so Lambda never times out.
    llm_enabled = bool(allow_llm and has_llm_key())
    llm_scope = get_llm_explain_scope()
    deadline_seconds = _compute_llm_deadline_seconds(context) if allow_llm else 0.0
    budget = CallBudget(MAX_LLM_CALLS if allow_llm else 0, deadline_seconds=deadline_seconds)
    candidate_indices = (
        [i for i, st in enumerate(classified) if should_explain_risk(st["risk"])] if llm_enabled else []
    )
    candidate_indices.sort(key=lambda i: (_RISK_PRIORITY.get(classified[i]["risk"], 9), i))
    eligible = candidate_indices[:MAX_LLM_CLAUSES]

    llm_clauses_used = 0
    if llm_enabled and eligible and MAX_LLM_CALLS >= 2 and deadline_seconds >= 0.5:
        workers = max(1, min(len(eligible), MAX_LLM_WORKERS))
        pool = ThreadPoolExecutor(max_workers=workers)
        try:
            futures = {
                pool.submit(explain_classified_clause, selected[i], classified[i], budget): i
                for i in eligible
            }
            pending = set(futures.keys())
            while pending:
                rem = budget.remaining_seconds()
                wait_timeout = 0.0 if rem is None else rem
                if rem is not None and rem <= 0:
                    break
                done, pending = wait(pending, timeout=wait_timeout, return_when=FIRST_COMPLETED)
                if not done:
                    break
                for fut in done:
                    idx = futures[fut]
                    try:
                        res = fut.result()
                    except Exception:
                        res = {**formatted[idx], "source": "llm_failed", "llm_error": "error"}
                    if res.get("llm_calls_used", 0) > 0:
                        llm_clauses_used += 1
                    formatted[idx] = res
            for fut in pending:
                fut.cancel()
                idx = futures[fut]
                formatted[idx] = {**formatted[idx], "source": "llm_failed", "llm_error": "deadline_exceeded"}
        finally:
            pool.shutdown(wait=False, cancel_futures=True)

    llm_succeeded = sum(1 for r in formatted if r.get("source") == "llm")
    llm_failed = sum(1 for r in formatted if r.get("source") == "llm_failed")
    llm_rejected = sum(1 for r in formatted if r.get("source") == "fixed_tip")
    llm_skipped = max(0, len(selected) - llm_succeeded - llm_failed - llm_rejected)
    high_indices = [i for i, st in enumerate(classified) if st["risk"] == "high"]
    llm_high_risk_skipped = sum(
        1 for i in high_indices if formatted[i].get("source") not in ("llm", "llm_failed", "fixed_tip")
    )

    results = []
    for c, res in zip(selected, formatted):
        res.pop("llm_calls_used", None)
        results.append({"text": c, **res})

    topic_coverage = check_topic_coverage("\n".join(selected))
    topics_not_found = [t for t in topic_coverage if not t["found"]]
    extra_rule_checks = run_extra_rule_checks(selected)

    meta = {
        "demo": is_demo,
        "total_clauses": total_clauses,
        "analyzed_clauses": len(selected),
        "truncated": truncated,
        "max_clauses": MAX_CLAUSES,
        "llm_enabled": llm_enabled,
        "llm_scope": llm_scope,
        "llm_timeout_seconds": get_llm_timeout(),
        "llm_succeeded": llm_succeeded,
        "llm_failed": llm_failed,
        "llm_rejected": llm_rejected,
        "llm_skipped": llm_skipped,
        "llm_high_risk_skipped": llm_high_risk_skipped,
        "llm_clauses_used": llm_clauses_used,
        "llm_clauses_limit": MAX_LLM_CLAUSES if allow_llm else 0,
        "llm_calls_used": budget.used,
        "llm_calls_limit": MAX_LLM_CALLS if allow_llm else 0,
        "llm_deadline_seconds": round(deadline_seconds, 2),
        "confidence_threshold": load_threshold(),
        "topic_coverage": topic_coverage,
        "topics_not_found": topics_not_found,
        "extra_rule_checks": extra_rule_checks,
        "extra_rule_disclaimer": EXTRA_RULE_DISCLAIMER,
    }
    return reply(200, json.dumps({"clauses": results, "meta": meta}), cookies=cookies)


def handler(event, context):
    http = event.get("requestContext", {}).get("http", {})
    method = (http.get("method") or "GET").upper()
    path = (http.get("path") or event.get("rawPath") or "/").rstrip("/") or "/"

    if path.startswith("/auth/"):
        return auth.dispatch(event, method, path)

    if method == "POST" and path == "/support":
        return support.handle_support(event)

    if method == "POST" and path == "/ask":
        return qa_agent.handle_ask(event, context=context)

    # Unauthenticated, zero-LLM demo using fixed server-side clauses from demo_rent_agreement.pdf
    if method == "POST" and path == "/demo":
        return _analyze_text(DEMO_AGREEMENT_TEXT, allow_llm=False, is_demo=True)

    if method != "POST":
        return reply(200, (Path(__file__).parent / "index.html").read_text("utf-8"), "text/html; charset=utf-8")

    # Protected user analysis endpoint: requires valid Cognito session cookie checked server-side
    _user, refresh_cookies, auth_err = auth.require_session(event)
    if auth_err is not None:
        return auth_err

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
        return reply(400, json.dumps({"error": "Could not read that file. Try a text PDF."}), cookies=refresh_cookies)

    return _analyze_text(text, allow_llm=True, is_demo=False, cookies=refresh_cookies, context=context)
