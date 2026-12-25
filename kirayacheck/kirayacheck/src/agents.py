"""LangGraph pipeline: classify (hybrid safety rule) -> explain -> critic (1 retry, then fixed tip)."""

import json
import os
import urllib.error
import urllib.request
from pathlib import Path
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from model import load_threshold, predict
from rules import classify as rule_classify
from rules import fixed_tip

_REF_PATH = Path(__file__).resolve().parent / "reference.json"
_REFERENCES = json.loads(_REF_PATH.read_text(encoding="utf-8"))

DEFAULT_BASE_URL = "https://api.openai.com/v1/chat/completions"
DEFAULT_MODEL = "gpt-4o-mini"
LLM_TIMEOUT = 15
MAX_RETRIES = 1
MAX_CALLS_PER_CLAUSE = 4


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
    allow_llm: bool
    llm_calls_used: int
    llm_calls_budget: int
    source: str


def has_llm_key() -> bool:
    return bool((os.environ.get("LLM_API_KEY") or "").strip())


def _get_api_key() -> str:
    return (os.environ.get("LLM_API_KEY") or "").strip()


def _call_llm(system_prompt: str, user_prompt: str) -> str:
    """Call an OpenAI-compatible chat completions API using LLM_API_KEY."""
    api_key = _get_api_key()
    if not api_key:
        raise RuntimeError("LLM_API_KEY is not set")

    url = (os.environ.get("LLM_BASE_URL") or DEFAULT_BASE_URL).strip()
    model_name = (os.environ.get("LLM_MODEL") or DEFAULT_MODEL).strip()
    payload = json.dumps(
        {
            "model": model_name,
            "temperature": 0.1,
            "max_tokens": 220,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=payload,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=LLM_TIMEOUT) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return data["choices"][0]["message"]["content"].strip()
    except urllib.error.HTTPError as exc:
        # Never include headers, request body, or API key in error details.
        raise RuntimeError(f"LLM HTTP error {exc.code}") from None
    except Exception:
        raise RuntimeError("LLM request failed") from None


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
        "llm_calls_used": 0,
        "source": "classifier",
    }


def _explain_node(state: ClauseState) -> dict:
    used = state.get("llm_calls_used", 0)
    budget = state.get("llm_calls_budget", MAX_CALLS_PER_CLAUSE)
    if used >= budget:
        return {"llm_failed": True, "source": "fixed_tip"}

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

    system_prompt = (
        "You explain risky Indian residential rent-agreement clauses in plain English "
        "for a tenant (2-3 short sentences max, information only, not legal advice). "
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
        explanation = _call_llm(system_prompt, user_prompt)
        if not explanation:
            return {"llm_failed": True, "llm_calls_used": used + 1, "source": "classifier"}
        return {"explanation": explanation, "llm_calls_used": used + 1, "llm_failed": False}
    except Exception:
        return {"llm_failed": True, "llm_calls_used": used + 1, "source": "classifier"}


def _critic_node(state: ClauseState) -> dict:
    used = state.get("llm_calls_used", 0)
    budget = state.get("llm_calls_budget", MAX_CALLS_PER_CLAUSE)
    if used >= budget:
        return {
            "llm_failed": True,
            "critique_passed": False,
            "critique_reason": "LLM call limit reached.",
            "source": "fixed_tip",
        }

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
        raw = _call_llm(system_prompt, user_prompt)
        start = raw.find("{")
        end = raw.rfind("}")
        if start == -1 or end == -1:
            raise ValueError("Non-JSON critic response")
        verdict = json.loads(raw[start : end + 1])
        supported = bool(verdict.get("supported", False))
        reason = str(verdict.get("reason", "")).strip()
    except Exception:
        return {
            "llm_failed": True,
            "llm_calls_used": used + 1,
            "critique_passed": False,
            "critique_reason": "Critic call failed.",
            "source": "classifier",
        }

    if supported:
        tip = explanation
        if is_unverified and "unverified" not in tip.lower():
            tip = f"{tip} (Note: based on an unverified draft reference — verify with state law or a lawyer.)"
        return {
            "llm_calls_used": used + 1,
            "critique_passed": True,
            "critique_reason": reason,
            "tip": tip,
            "source": "llm",
        }
    return {
        "llm_calls_used": used + 1,
        "critique_passed": False,
        "critique_reason": reason or "Explanation included claims not supported by the reference.",
        "retries": state.get("retries", 0) + 1,
    }


def _fallback_node(state: ClauseState) -> dict:
    """Return the fixed tip when critic rejects after retry, budget ends, or LLM fails."""
    source = state.get("source") if state.get("source") in ("classifier", "fixed_tip") else "fixed_tip"
    return {
        "tip": fixed_tip(state["type"], state["model_risk"]),
        "source": "fixed_tip" if not state.get("llm_failed") else source,
    }


def _route_after_classify(state: ClauseState) -> str:
    if (
        state.get("risk") == "high"
        and state.get("allow_llm", True)
        and state.get("llm_calls_budget", MAX_CALLS_PER_CLAUSE) >= 2
        and has_llm_key()
    ):
        return "explain"
    return END


def _route_after_explain(state: ClauseState) -> str:
    if state.get("llm_failed"):
        return "fallback"
    return "critic"


def _route_after_critic(state: ClauseState) -> str:
    if state.get("llm_failed"):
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


_GRAPH = build_graph()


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
    return {
        "type": out["type"],
        "risk": out["risk"],
        "model_risk": out["model_risk"],
        "rule_risk": out["rule_risk"],
        "confidence": out["confidence"],
        "review_reason": out.get("review_reason", ""),
        "tip": out["tip"],
        "source": out["source"],
        "reference_status": out.get("reference_status", "unverified"),
        "llm_calls_used": out.get("llm_calls_used", 0),
    }
