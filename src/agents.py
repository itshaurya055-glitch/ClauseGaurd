"""LangGraph pipeline: classify (hybrid safety rule) -> explain -> critic (1 retry, then fixed tip)."""

import json
import logging
import os
import socket
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from model import load_threshold, predict
from rules import classify as rule_classify
from rules import fixed_tip

logger = logging.getLogger(__name__)
if not logger.handlers:
    logger.setLevel(logging.INFO)

_REF_PATH = Path(__file__).resolve().parent / "reference.json"
_REFERENCES = json.loads(_REF_PATH.read_text(encoding="utf-8"))

DEFAULT_BASE_URL = "https://api.openai.com/v1/chat/completions"
DEFAULT_MODEL = "gpt-4o-mini"
DEFAULT_LLM_TIMEOUT = 25
MAX_RETRIES = 1
MAX_CALLS_PER_CLAUSE = 4


def get_llm_timeout() -> int:
    raw = _strip_env("LLM_TIMEOUT", str(DEFAULT_LLM_TIMEOUT))
    try:
        return max(1, min(60, int(raw)))
    except ValueError:
        return DEFAULT_LLM_TIMEOUT


def get_llm_explain_scope() -> str:
    scope = _strip_env("LLM_EXPLAIN_SCOPE", "all").lower()
    return scope if scope in ("all", "high_only") else "all"


def should_explain_risk(risk: str) -> bool:
    if get_llm_explain_scope() == "all":
        return True
    return risk == "high"


class LLMCallError(RuntimeError):
    """Non-secret LLM failure carrying error type, short code, and HTTP status."""

    def __init__(self, code: str, error_type: str, http_status: int | None = None):
        super().__init__(code)
        self.code = code
        self.error_type = error_type
        self.http_status = http_status


class CallBudget:
    """Thread-safe shared LLM HTTP call budget and monotonic deadline for one request."""

    def __init__(self, limit: int, deadline_seconds: float | None = None):
        self._limit = max(0, int(limit))
        self._used = 0
        self._lock = threading.Lock()
        self._deadline = (
            time.monotonic() + max(0.0, float(deadline_seconds))
            if deadline_seconds is not None
            else None
        )

    def remaining_seconds(self) -> float | None:
        if self._deadline is None:
            return None
        return max(0.0, self._deadline - time.monotonic())

    def is_expired(self) -> bool:
        rem = self.remaining_seconds()
        return rem is not None and rem < 0.5

    def effective_timeout(self, per_call_timeout: int) -> float:
        rem = self.remaining_seconds()
        if rem is None:
            return float(per_call_timeout)
        return max(0.5, min(float(per_call_timeout), rem))

    def try_acquire(self) -> bool:
        with self._lock:
            if self.is_expired():
                return False
            if self._used >= self._limit:
                return False
            self._used += 1
            return True

    @property
    def used(self) -> int:
        with self._lock:
            return self._used

    @property
    def remaining(self) -> int:
        with self._lock:
            return max(0, self._limit - self._used)


class ClauseState(TypedDict, total=False):
    clause: str
    type: str
    risk: str
    model_risk: str
    rule_type: str
    rule_risk: str
    confidence: float
    review_reason: str
    tip: str
    reference: dict
    reference_status: str
    explanation: str
    critique_passed: bool
    critique_reason: str
    retries: int
    llm_failed: bool
    llm_error: str
    budget_exhausted: bool
    allow_llm: bool
    llm_calls_used: int
    llm_calls_budget: int
    budget_id: str
    source: str


_BUDGET_LOCK = threading.Lock()
_ACTIVE_BUDGETS: dict[str, CallBudget] = {}
_THREAD_LOCAL = threading.local()


def _register_budget(budget: CallBudget) -> str:
    bid = uuid.uuid4().hex
    with _BUDGET_LOCK:
        _ACTIVE_BUDGETS[bid] = budget
    return bid


def _unregister_budget(bid: str) -> None:
    with _BUDGET_LOCK:
        _ACTIVE_BUDGETS.pop(bid, None)


def _get_budget_from_state(state: ClauseState) -> CallBudget | None:
    bid = state.get("budget_id")
    if bid is None:
        return None
    with _BUDGET_LOCK:
        return _ACTIVE_BUDGETS.get(bid)


def _acquire_from_state(state: ClauseState) -> tuple[bool, str]:
    bid = state.get("budget_id")
    if bid is not None:
        b = _get_budget_from_state(state)
        if b is None:
            return False, "budget_exhausted"  # fail closed if shared budget is no longer active
        if b.is_expired():
            return False, "deadline_exceeded"
        if not b.try_acquire():
            return False, "deadline_exceeded" if b.is_expired() else "budget_exhausted"
        return True, ""
    if state.get("llm_calls_used", 0) < state.get("llm_calls_budget", MAX_CALLS_PER_CLAUSE):
        return True, ""
    return False, "budget_exhausted"


def _strip_env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip().strip('"').strip("'")


def has_llm_key() -> bool:
    return bool(_strip_env("LLM_API_KEY"))


def _get_api_key() -> str:
    return _strip_env("LLM_API_KEY")


def _get_chat_url() -> str:
    url = _strip_env("LLM_BASE_URL", DEFAULT_BASE_URL).rstrip("/")
    if not url.endswith("/chat/completions"):
        url = f"{url}/chat/completions"
    return url


def _log_llm_error(role: str, model_name: str, error_type: str, http_status: int | None, latency_ms: int) -> None:
    # Strictly non-secret metadata: NEVER log API key, headers, request body, clause text, or response body.
    logger.warning(
        "LLM_ERROR role=%s model=%s error_type=%s http_status=%s latency_ms=%d",
        role,
        model_name,
        error_type,
        http_status if http_status is not None else "none",
        latency_ms,
    )


def _call_llm(system_prompt: str, user_prompt: str, role: str = "llm") -> str:
    """Call an OpenAI-compatible chat completions API using LLM_API_KEY."""
    api_key = _get_api_key()
    if not api_key:
        raise LLMCallError("no_key", "MissingKey", None)

    url = _get_chat_url()
    model_name = _strip_env("LLM_MODEL", DEFAULT_MODEL)
    timeout_s = getattr(_THREAD_LOCAL, "timeout_override", None) or get_llm_timeout()
    body = {
        "model": model_name,
        "temperature": 0.1,
        "max_tokens": 220,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    if _strip_env("LLM_DISABLE_THINKING").lower() in ("1", "true", "yes"):
        body["chat_template_kwargs"] = {"enable_thinking": False}
    payload = json.dumps(body).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=payload,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
    )
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        content = data["choices"][0]["message"].get("content")
        return (content or "").strip()
    except urllib.error.HTTPError as exc:
        ms = int((time.perf_counter() - t0) * 1000)
        _log_llm_error(role, model_name, "HTTPError", exc.code, ms)
        raise LLMCallError(f"http_{exc.code}", "HTTPError", exc.code) from None
    except urllib.error.URLError as exc:
        ms = int((time.perf_counter() - t0) * 1000)
        reason_type = type(exc.reason).__name__ if exc.reason else "URLError"
        is_timeout = isinstance(exc.reason, (TimeoutError, socket.timeout))
        code = "timeout" if is_timeout else "network_error"
        _log_llm_error(role, model_name, reason_type, None, ms)
        raise LLMCallError(code, reason_type, None) from None
    except (TimeoutError, socket.timeout) as exc:
        ms = int((time.perf_counter() - t0) * 1000)
        _log_llm_error(role, model_name, type(exc).__name__, None, ms)
        raise LLMCallError("timeout", type(exc).__name__, None) from None
    except Exception as exc:
        ms = int((time.perf_counter() - t0) * 1000)
        _log_llm_error(role, model_name, type(exc).__name__, None, ms)
        raise LLMCallError("error", type(exc).__name__, None) from None


def _ref_for(clause_type: str) -> dict:
    return _REFERENCES.get(clause_type, _REFERENCES["Other"])


def _needs_review_reasons(model_risk: str, rule_risk: str, confidence: float, threshold: float) -> list[str]:
    reasons = []
    if rule_risk == "high" and model_risk == "check":
        reasons.append("Keyword rules flagged potential risk while the model rated this check.")
    if confidence < threshold:
        reasons.append(f"Low model confidence ({confidence:.0%} < {threshold:.0%} threshold).")
    return reasons


def _classify_node(state: ClauseState) -> dict:
    clause = state["clause"]
    res = predict(clause)
    rl = rule_classify(clause)
    threshold = load_threshold()
    ref = _ref_for(res["type"])
    ref_status = str(ref.get("status", "unverified"))

    reasons = _needs_review_reasons(res["risk"], rl["risk"], res["confidence"], threshold)
    effective_risk = "needs_review" if reasons else res["risk"]

    if effective_risk == "needs_review":
        suggested = fixed_tip(res["type"], "high") if rl["risk"] == "high" else fixed_tip(res["type"], res["risk"])
        tip = f"Needs manual review: {' '.join(reasons)} Suggested check: {suggested}"
    else:
        tip = fixed_tip(res["type"], res["risk"])

    return {
        "type": res["type"],
        "risk": effective_risk,
        "model_risk": res["risk"],
        "rule_type": rl["type"],
        "rule_risk": rl["risk"],
        "confidence": res["confidence"],
        "review_reason": " ".join(reasons),
        "tip": tip,
        "reference": ref,
        "reference_status": ref_status,
        "explanation": "",
        "critique_passed": False,
        "critique_reason": "",
        "retries": 0,
        "llm_failed": False,
        "llm_error": "",
        "budget_exhausted": False,
        "llm_calls_used": 0,
        "source": "classifier",
    }


def _explain_node(state: ClauseState) -> dict:
    used = state.get("llm_calls_used", 0)
    ok, reason = _acquire_from_state(state)
    if not ok:
        return {
            "budget_exhausted": True,
            "llm_error": reason,
            "source": "classifier" if used == 0 else "fixed_tip",
        }
    budget = _get_budget_from_state(state)
    _THREAD_LOCAL.timeout_override = budget.effective_timeout(get_llm_timeout()) if budget else None

    ref = state["reference"]
    is_unverified = state.get("reference_status") != "verified"
    authority_rule = (
        "The provided Reference JSON entry is an UNVERIFIED DRAFT summary, NOT legal authority. "
        "Do NOT state claims as binding law, do NOT say a clause is 'illegal', 'void', or "
        "'unenforceable', and frame points cautiously (e.g., 'draft reference notes...', "
        "'commonly worth checking', 'verify with applicable state law or a lawyer')."
        if is_unverified
        else "State only points directly supported by the verified Reference JSON entry."
    )
    feedback = ""
    if state.get("retries", 0) > 0 and state.get("critique_reason"):
        feedback = (
            f"\nPrevious draft was rejected by the reviewer because: "
            f"{state['critique_reason']}\nFix that issue and rely ONLY on the reference below."
        )

    risk_label = state.get("risk", "check")
    if risk_label == "high":
        task_line = "Explain why this Indian residential rent-agreement clause may be risky for a tenant"
    elif risk_label == "needs_review":
        task_line = "Explain briefly what a tenant should double-check in this Indian residential rent-agreement clause"
    else:
        task_line = "Briefly summarize what this Indian residential rent-agreement clause means for a tenant in a calm, neutral tone"

    system_prompt = (
        f"{task_line} in plain English (2-3 short sentences max, information only, not legal advice). "
        "Plain text only, no markdown. "
        "STRICT RULE: Use ONLY facts explicitly stated in the provided Reference JSON entry. "
        "Do NOT cite any law, section, cap, deadline, or rule that is not in the Reference entry. "
        + authority_rule
    )
    user_prompt = (
        f"Clause type: {state['type']} (risk: {state['risk']})\n"
        f"Clause: {state['clause']}\n"
        f"Reference entry (ONLY allowed source): {json.dumps(ref, ensure_ascii=False)}"
        f"{feedback}"
    )
    try:
        try:
            explanation = _call_llm(system_prompt, user_prompt, role="explain")
        except TypeError:
            # Support 2-arg mocks in unit tests
            explanation = _call_llm(system_prompt, user_prompt)
        if not explanation:
            _log_llm_error("explain", _strip_env("LLM_MODEL", DEFAULT_MODEL), "EmptyResponse", None, 0)
            return {
                "llm_failed": True,
                "llm_error": "empty_response",
                "llm_calls_used": used + 1,
                "source": "llm_failed",
            }
        return {"explanation": explanation, "llm_calls_used": used + 1, "llm_failed": False, "llm_error": ""}
    except LLMCallError as exc:
        return {
            "llm_failed": True,
            "llm_error": exc.code,
            "llm_calls_used": used + 1,
            "source": "llm_failed",
        }
    except Exception as exc:
        _log_llm_error("explain", _strip_env("LLM_MODEL", DEFAULT_MODEL), type(exc).__name__, None, 0)
        return {
            "llm_failed": True,
            "llm_error": "error",
            "llm_calls_used": used + 1,
            "source": "llm_failed",
        }
    finally:
        _THREAD_LOCAL.timeout_override = None


def _critic_node(state: ClauseState) -> dict:
    used = state.get("llm_calls_used", 0)
    ok, reason = _acquire_from_state(state)
    if not ok:
        return {
            "budget_exhausted": True,
            "llm_error": reason,
            "critique_passed": False,
            "critique_reason": "LLM deadline or call limit reached.",
            "source": "fixed_tip",
        }
    budget = _get_budget_from_state(state)
    _THREAD_LOCAL.timeout_override = budget.effective_timeout(get_llm_timeout()) if budget else None

    ref = state["reference"]
    is_unverified = state.get("reference_status") != "verified"
    explanation = (state.get("explanation") or "").strip()
    if not explanation:
        return {
            "critique_passed": False,
            "critique_reason": "Empty explanation.",
            "retries": state.get("retries", 0) + 1,
        }

    authority_check = (
        "Also REJECT if the candidate explanation presents the unverified draft reference as "
        "binding legal authority (for example, declaring a clause 'illegal', 'void', "
        "'unenforceable', or 'the law requires' without caveat)."
        if is_unverified
        else ""
    )
    system_prompt = (
        "You are a strict fact-checking critic. Check whether every legal claim, number, "
        "cap, section, and rule in the candidate explanation is directly supported by the "
        "provided Reference JSON entry. "
        + authority_check
        + ' Reply ONLY with JSON: {"supported": true, "reason": "short note"} or '
        '{"supported": false, "reason": "what is unsupported"}.'
    )
    user_prompt = (
        f"Reference entry: {json.dumps(ref, ensure_ascii=False)}\n"
        f"Candidate explanation: {explanation}"
    )
    try:
        try:
            raw = _call_llm(system_prompt, user_prompt, role="critic")
        except TypeError:
            raw = _call_llm(system_prompt, user_prompt)
        start = raw.find("{")
        end = raw.rfind("}")
        if start == -1 or end == -1:
            raise LLMCallError("invalid_json", "InvalidJSON", None)
        verdict = json.loads(raw[start : end + 1])
        supported = bool(verdict.get("supported", False))
        reason = str(verdict.get("reason", "")).strip()
    except LLMCallError as exc:
        if exc.code == "invalid_json":
            _log_llm_error("critic", _strip_env("LLM_MODEL", DEFAULT_MODEL), exc.error_type, None, 0)
        return {
            "llm_failed": True,
            "llm_error": exc.code,
            "llm_calls_used": used + 1,
            "critique_passed": False,
            "critique_reason": "Critic call failed.",
            "source": "llm_failed",
        }
    except Exception as exc:
        _log_llm_error("critic", _strip_env("LLM_MODEL", DEFAULT_MODEL), type(exc).__name__, None, 0)
        return {
            "llm_failed": True,
            "llm_error": "error",
            "llm_calls_used": used + 1,
            "critique_passed": False,
            "critique_reason": "Critic call failed.",
            "source": "llm_failed",
        }
    finally:
        _THREAD_LOCAL.timeout_override = None

    if supported:
        tip = explanation
        if is_unverified and "unverified" not in tip.lower():
            tip = f"{tip} (Note: based on an unverified draft reference — verify with state law or a lawyer.)"
        return {
            "llm_calls_used": used + 1,
            "critique_passed": True,
            "critique_reason": reason,
            "llm_error": "",
            "tip": tip,
            "source": "llm",
        }
    return {
        "llm_calls_used": used + 1,
        "critique_passed": False,
        "critique_reason": reason or "Explanation included claims not supported by the reference.",
        "llm_error": "rejected",
        "retries": state.get("retries", 0) + 1,
    }


def _fallback_node(state: ClauseState) -> dict:
    """Return the fixed tip when critic rejects after retry, budget ends, or LLM fails."""
    if state.get("llm_failed"):
        source = "llm_failed"
        llm_error = state.get("llm_error") or "error"
    elif state.get("budget_exhausted"):
        source = "classifier" if state.get("llm_calls_used", 0) == 0 else "fixed_tip"
        llm_error = state.get("llm_error") or "budget_exhausted"
    else:
        source = "fixed_tip"
        llm_error = "rejected"
    if state.get("risk") == "needs_review":
        tip = state.get("tip") or fixed_tip(state["type"], state["model_risk"])
    else:
        tip = fixed_tip(state["type"], state["model_risk"])
    return {
        "tip": tip,
        "source": source,
        "llm_error": llm_error,
    }


def _route_after_classify(state: ClauseState) -> str:
    if (
        should_explain_risk(state.get("risk", ""))
        and state.get("allow_llm", True)
        and state.get("llm_calls_budget", MAX_CALLS_PER_CLAUSE) >= 2
        and has_llm_key()
    ):
        return "explain"
    return END


def _route_after_explain(state: ClauseState) -> str:
    if state.get("llm_failed") or state.get("budget_exhausted"):
        return "fallback"
    return "critic"


def _route_after_critic(state: ClauseState) -> str:
    if state.get("llm_failed") or state.get("budget_exhausted"):
        return "fallback"
    if state.get("critique_passed"):
        return END
    if state.get("retries", 0) <= MAX_RETRIES and state.get("llm_calls_used", 0) < state.get(
        "llm_calls_budget", MAX_CALLS_PER_CLAUSE
    ):
        return "explain"
    return "fallback"


def build_graph():
    g = StateGraph(ClauseState)
    g.add_node("classify", _classify_node)
    g.add_node("explain", _explain_node)
    g.add_node("critic", _critic_node)
    g.add_node("fallback", _fallback_node)

    g.add_edge(START, "classify")
    g.add_conditional_edges("classify", _route_after_classify, {"explain": "explain", END: END})
    g.add_conditional_edges("explain", _route_after_explain, {"critic": "critic", "fallback": "fallback"})
    g.add_conditional_edges(
        "critic",
        _route_after_critic,
        {"explain": "explain", "fallback": "fallback", END: END},
    )
    g.add_edge("fallback", END)
    return g.compile()


def _build_explain_graph():
    g = StateGraph(ClauseState)
    g.add_node("explain", _explain_node)
    g.add_node("critic", _critic_node)
    g.add_node("fallback", _fallback_node)

    g.add_edge(START, "explain")
    g.add_conditional_edges("explain", _route_after_explain, {"critic": "critic", "fallback": "fallback"})
    g.add_conditional_edges(
        "critic",
        _route_after_critic,
        {"explain": "explain", "fallback": "fallback", END: END},
    )
    g.add_edge("fallback", END)
    return g.compile()


_GRAPH = build_graph()
_EXPLAIN_GRAPH = _build_explain_graph()


def _format_output(out: dict) -> dict:
    return {
        "type": out["type"],
        "risk": out["risk"],
        "model_risk": out["model_risk"],
        "rule_risk": out["rule_risk"],
        "confidence": out["confidence"],
        "review_reason": out.get("review_reason", ""),
        "tip": out["tip"],
        "source": out["source"],
        "llm_error": out.get("llm_error", ""),
        "reference_status": out.get("reference_status", "unverified"),
        "llm_calls_used": out.get("llm_calls_used", 0),
    }


def classify_clause(clause: str) -> dict:
    """Classify one clause locally with hybrid safety rule (no LLM call)."""
    return _classify_node({"clause": clause})


def explain_classified_clause(clause: str, classified: dict, budget: CallBudget) -> dict:
    """Run explain -> critic (1 retry) -> fallback using a shared thread-safe CallBudget."""
    state: ClauseState = {**classified, "clause": clause, "allow_llm": True}
    if not has_llm_key() or not should_explain_risk(classified.get("risk", "")):
        return _format_output(state)
    bid = _register_budget(budget)
    try:
        state["budget_id"] = bid
        state["llm_calls_budget"] = MAX_CALLS_PER_CLAUSE
        out = _EXPLAIN_GRAPH.invoke(state)
        return _format_output(out)
    finally:
        _unregister_budget(bid)


def analyze_clause(
    clause: str,
    allow_llm: bool = True,
    llm_calls_budget: int = MAX_CALLS_PER_CLAUSE,
) -> dict:
    """Run classify (with hybrid safety rule) -> optional LLM explain/critic."""
    out = _GRAPH.invoke(
        {
            "clause": clause,
            "allow_llm": allow_llm,
            "llm_calls_budget": max(0, llm_calls_budget),
        }
    )
    return _format_output(out)
