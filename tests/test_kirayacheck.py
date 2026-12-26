"""Unit tests for rules.py, agents.py, logging safety, and parallel execution/limits in app.py."""

import io
import json
import os
import sys
import threading
import time
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

SRC_DIR = Path(__file__).resolve().parent.parent / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

import agents
import app
import auth
import rules


class TestRules(unittest.TestCase):
    def test_multi_match_returns_high_over_earlier_check(self):
        clause = "The landlord may increase the monthly rent at any time at his sole discretion without prior written notice."
        res = rules.classify(clause)
        self.assertEqual(res["type"], "Rent increase")
        self.assertEqual(res["risk"], "high")

    def test_multi_match_termination_high_over_deposit_check(self):
        clause = "The landlord holds a deposit and may evict the tenant at his sole discretion."
        res = rules.classify(clause)
        self.assertEqual(res["type"], "Termination")
        self.assertEqual(res["risk"], "high")

    def test_multi_match_all_check_returns_first_check(self):
        clause = "The security deposit is refundable and either party shall give one month written notice."
        res = rules.classify(clause)
        self.assertEqual(res["type"], "Deposit")
        self.assertEqual(res["risk"], "check")

    def test_other_when_no_match(self):
        res = rules.classify("One covered parking slot is assigned for the tenant vehicle.")
        self.assertEqual(res["type"], "Other")
        self.assertEqual(res["risk"], "none")


class TestAgentsAndParallelApp(unittest.TestCase):
    def setUp(self):
        self._orig_predict = agents.predict
        self._orig_llm = agents._call_llm
        self._orig_require_session = auth.require_session
        self._orig_key = os.environ.get("LLM_API_KEY")
        self._orig_scope = os.environ.get("LLM_EXPLAIN_SCOPE")
        self._orig_max_c = app.MAX_LLM_CLAUSES
        self._orig_max_calls = app.MAX_LLM_CALLS
        auth.require_session = lambda _event: ({"name": "Test User", "email": "test@example.com", "emailVerified": True}, None, None)
        os.environ["LLM_API_KEY"] = "unit-test-sentinel-key"
        os.environ["LLM_EXPLAIN_SCOPE"] = "high_only"
        app.MAX_LLM_CLAUSES = 5
        app.MAX_LLM_CALLS = 10

    def tearDown(self):
        agents.predict = self._orig_predict
        agents._call_llm = self._orig_llm
        auth.require_session = self._orig_require_session
        app.MAX_LLM_CLAUSES = self._orig_max_c
        app.MAX_LLM_CALLS = self._orig_max_calls
        if self._orig_key is None:
            os.environ.pop("LLM_API_KEY", None)
        else:
            os.environ["LLM_API_KEY"] = self._orig_key
        if self._orig_scope is None:
            os.environ.pop("LLM_EXPLAIN_SCOPE", None)
        else:
            os.environ["LLM_EXPLAIN_SCOPE"] = self._orig_scope

    def test_all_scope_explains_check_none_and_needs_review(self):
        os.environ["LLM_EXPLAIN_SCOPE"] = "all"
        calls = 0

        def fake_llm(sp, up, role="llm"):
            nonlocal calls
            calls += 1
            if role == "critic":
                return json.dumps({"supported": True, "reason": "Supported."})
            return "Calm plain text summary based on draft reference."

        agents._call_llm = fake_llm
        for mock_res in [
            {"type": "Deposit", "risk": "check", "confidence": 0.99},
            {"type": "Notice period", "risk": "check", "confidence": 0.98},
            {"type": "Other", "risk": "none", "confidence": 0.97},
            {"type": "Rent increase", "risk": "high", "confidence": 0.72},
        ]:
            agents.predict = lambda _, r=mock_res: r
            res = agents.analyze_clause("Sample clause for testing scope all.")
            self.assertEqual(res["source"], "llm", res)
            self.assertEqual(res["llm_calls_used"], 2)
        self.assertEqual(calls, 8)

    def test_hybrid_rule_disagreement_flags_needs_review(self):
        agents.predict = lambda _: {"type": "Deposit", "risk": "check", "confidence": 0.99}
        agents._call_llm = lambda *a: self.fail("LLM must not be called for needs_review")
        res = agents.analyze_clause("The security deposit shall be forfeited if leaving early.")
        self.assertEqual(res["risk"], "needs_review")
        self.assertEqual(res["source"], "classifier")
        self.assertEqual(res["llm_calls_used"], 0)
        self.assertIn("Keyword rules flagged", res["review_reason"])

    def test_low_confidence_flags_needs_review(self):
        agents.predict = lambda _: {"type": "Rent increase", "risk": "high", "confidence": 0.72}
        agents._call_llm = lambda *a: self.fail("LLM must not be called for needs_review")
        res = agents.analyze_clause("Rent may adjust annually.")
        self.assertEqual(res["risk"], "needs_review")
        self.assertEqual(res["source"], "classifier")
        self.assertEqual(res["llm_calls_used"], 0)
        self.assertIn("Low model confidence", res["review_reason"])

    def test_explainer_prompt_requests_plain_text_and_unverified_caveat(self):
        seen_prompts = []

        def fake_llm(sp, up):
            seen_prompts.append(sp)
            if len(seen_prompts) == 1:
                return "Draft reference notes deposits are capped at two months rent in the model framework."
            return json.dumps({"supported": True, "reason": "Supported."})

        agents.predict = lambda _: {"type": "Deposit", "risk": "high", "confidence": 0.98}
        agents._call_llm = fake_llm
        res = agents.analyze_clause("The deposit is non-refundable.")
        self.assertIn("Plain text only, no markdown.", seen_prompts[0])
        self.assertIn("UNVERIFIED DRAFT", seen_prompts[0])
        self.assertEqual(res["source"], "llm")
        self.assertEqual(res["llm_error"], "")
        self.assertIn("unverified draft reference", res["tip"].lower())

    def test_critic_retry_once_then_fixed_tip(self):
        calls = 0

        def fake_llm(sp, up):
            nonlocal calls
            calls += 1
            if "fact-checking critic" in sp:
                return json.dumps({"supported": False, "reason": "Unsupported claim."})
            return "Unsupported claim."

        agents.predict = lambda _: {"type": "Termination", "risk": "high", "confidence": 0.99}
        agents._call_llm = fake_llm
        res = agents.analyze_clause("Evict immediately without notice.")
        self.assertEqual(calls, 4)
        self.assertEqual(res["source"], "fixed_tip")
        self.assertEqual(res["llm_error"], "rejected")
        self.assertEqual(res["tip"], rules.FIXED_TIPS["Termination"])

    def test_llm_error_reports_llm_failed_and_never_leaks_key(self):
        def boom(sp, up, role="llm"):
            raise agents.LLMCallError("timeout", "TimeoutError", None)

        agents.predict = lambda _: {"type": "Lock-in", "risk": "high", "confidence": 0.99}
        agents._call_llm = boom
        res = agents.analyze_clause("Pay remaining lock-in rent.")
        self.assertEqual(res["source"], "llm_failed")
        self.assertEqual(res["llm_error"], "timeout")
        self.assertEqual(res["tip"], rules.FIXED_TIPS["Lock-in"])
        self.assertNotIn("unit-test-sentinel-key", json.dumps(res))

    def test_http_error_logging_excludes_key_and_clause_text(self):
        secret_clause = "PRIVATE_CLAUSE_TEXT_XYZ999 deposit is non-refundable."
        err = urllib.error.HTTPError(
            "https://example.com/v1/chat/completions",
            429,
            "Too Many Requests",
            hdrs=None,
            fp=io.BytesIO(b'{"error":"rate limited"}'),
        )
        with mock.patch("urllib.request.urlopen", side_effect=err), self.assertLogs("agents", level="WARNING") as cm:
            with self.assertRaises(agents.LLMCallError) as ctx:
                agents._call_llm("sys", secret_clause, role="explain")
        self.assertEqual(ctx.exception.code, "http_429")
        self.assertEqual(ctx.exception.http_status, 429)
        log_text = "\n".join(cm.output)
        self.assertIn("error_type=HTTPError", log_text)
        self.assertIn("http_status=429", log_text)
        self.assertNotIn("unit-test-sentinel-key", log_text)
        self.assertNotIn("PRIVATE_CLAUSE_TEXT_XYZ999", log_text)

    def test_timeout_logging_excludes_key_and_clause_text(self):
        secret_clause = "PRIVATE_CLAUSE_TEXT_TIMEOUT888"
        with mock.patch("urllib.request.urlopen", side_effect=TimeoutError("timed out")), self.assertLogs(
            "agents", level="WARNING"
        ) as cm:
            with self.assertRaises(agents.LLMCallError) as ctx:
                agents._call_llm("sys", secret_clause, role="explain")
        self.assertEqual(ctx.exception.code, "timeout")
        log_text = "\n".join(cm.output)
        self.assertIn("error_type=TimeoutError", log_text)
        self.assertIn("http_status=none", log_text)
        self.assertNotIn("unit-test-sentinel-key", log_text)
        self.assertNotIn("PRIVATE_CLAUSE_TEXT_TIMEOUT888", log_text)

    def test_parallel_execution_and_meta_counters(self):
        lock = threading.Lock()
        active = 0
        max_active = 0
        total_calls = 0

        def slow_llm(sp, up):
            nonlocal active, max_active, total_calls
            with lock:
                total_calls += 1
                active += 1
                max_active = max(max_active, active)
            try:
                time.sleep(0.15)
                if "fact-checking critic" in sp:
                    return json.dumps({"supported": True, "reason": "Grounded."})
                return "Plain text cautious explanation from draft reference."
            finally:
                with lock:
                    active -= 1

        agents.predict = lambda _: {"type": "Termination", "risk": "high", "confidence": 0.98}
        agents._call_llm = slow_llm

        doc = "\n\n".join([f"{i}. The landlord may evict immediately without notice." for i in range(1, 9)])
        t0 = time.perf_counter()
        resp = app.handler(
            {"requestContext": {"http": {"method": "POST"}}, "body": json.dumps({"text": doc})},
            None,
        )
        elapsed = time.perf_counter() - t0
        body = json.loads(resp["body"])
        meta = body["meta"]

        self.assertEqual(resp["statusCode"], 200)
        self.assertEqual(total_calls, 10)
        self.assertEqual(meta["llm_calls_used"], 10)
        self.assertEqual(meta["llm_succeeded"], 5)
        self.assertEqual(meta["llm_failed"], 0)
        self.assertEqual(meta["llm_rejected"], 0)
        self.assertEqual(meta["llm_high_risk_skipped"], 3)
        self.assertGreaterEqual(max_active, 2, f"Expected parallel execution, max_active={max_active}")
        self.assertLess(elapsed, 0.90, f"Expected parallel speedup, elapsed={elapsed:.2f}s")

    def test_all_failed_reports_zero_succeeded_and_exact_failed_count(self):
        def timeout_llm(sp, up, role="llm"):
            raise agents.LLMCallError("timeout", "TimeoutError", None)

        agents.predict = lambda _: {"type": "Termination", "risk": "high", "confidence": 0.98}
        agents._call_llm = timeout_llm
        doc = "\n\n".join([f"{i}. The landlord may evict immediately without notice." for i in range(1, 4)])
        resp = app.handler(
            {"requestContext": {"http": {"method": "POST"}}, "body": json.dumps({"text": doc})},
            None,
        )
        body = json.loads(resp["body"])
        meta = body["meta"]
        self.assertEqual(meta["llm_succeeded"], 0)
        self.assertEqual(meta["llm_failed"], 3)
        self.assertEqual(meta["llm_rejected"], 0)
        self.assertEqual(meta["llm_high_risk_skipped"], 0)
        self.assertTrue(all(c["source"] == "llm_failed" and c["llm_error"] == "timeout" for c in body["clauses"]))

    def test_parallel_retry_storm_never_exceeds_max_calls(self):
        lock = threading.Lock()
        total_calls = 0

        def always_reject(sp, up):
            nonlocal total_calls
            with lock:
                total_calls += 1
            time.sleep(0.05)
            if "fact-checking critic" in sp:
                return json.dumps({"supported": False, "reason": "Unsupported."})
            return "Unsupported claim."

        agents.predict = lambda _: {"type": "Termination", "risk": "high", "confidence": 0.98}
        agents._call_llm = always_reject

        doc = "\n\n".join([f"{i}. The landlord may evict immediately without notice." for i in range(1, 9)])
        resp = app.handler(
            {"requestContext": {"http": {"method": "POST"}}, "body": json.dumps({"text": doc})},
            None,
        )
        body = json.loads(resp["body"])
        meta = body["meta"]
        self.assertEqual(resp["statusCode"], 200)
        self.assertEqual(total_calls, 10)
        self.assertEqual(meta["llm_calls_used"], 10)
        self.assertEqual(meta["llm_succeeded"], 0)
        self.assertEqual(meta["llm_failed"], 0)
        self.assertGreaterEqual(meta["llm_rejected"], 3)
        self.assertLessEqual(meta["llm_rejected"], 5)
        self.assertEqual(meta["llm_rejected"] + meta["llm_high_risk_skipped"], 8)

    def test_clause_limit_truncates_at_30(self):
        agents.predict = lambda _: {"type": "Other", "risk": "none", "confidence": 0.98}
        doc = "\n\n".join([f"{i}. One covered parking slot is assigned for the tenant." for i in range(1, 36)])
        resp = app.handler(
            {"requestContext": {"http": {"method": "POST"}}, "body": json.dumps({"text": doc})},
            None,
        )
        body = json.loads(resp["body"])
        self.assertEqual(resp["statusCode"], 200)
        self.assertEqual(body["meta"]["total_clauses"], 35)
        self.assertEqual(body["meta"]["analyzed_clauses"], 30)
        self.assertTrue(body["meta"]["truncated"])
        self.assertEqual(len(body["clauses"]), 30)

    def test_slow_llm_falls_back_within_request_deadline(self):
        orig_cap = app.MAX_REQUEST_LLM_SECONDS
        orig_buf = app.LAMBDA_DEADLINE_BUFFER_S
        app.MAX_REQUEST_LLM_SECONDS = 0.6
        app.LAMBDA_DEADLINE_BUFFER_S = 0.0

        def hang_forever(sp, up, role="llm"):
            time.sleep(5.0)
            return "Too late."

        class FakeContext:
            def get_remaining_time_in_millis(self):
                return 90000

        agents.predict = lambda _: {"type": "Deposit", "risk": "high", "confidence": 0.99}
        agents._call_llm = hang_forever
        try:
            doc = "\n\n".join(
                [f"{i}. The security deposit shall be forfeited if the tenant leaves early." for i in range(1, 4)]
            )
            t0 = time.perf_counter()
            resp = app.handler(
                {"requestContext": {"http": {"method": "POST"}}, "body": json.dumps({"text": doc})},
                FakeContext(),
            )
            elapsed = time.perf_counter() - t0
            body = json.loads(resp["body"])
            self.assertEqual(resp["statusCode"], 200)
            self.assertLess(elapsed, 2.0, f"Request exceeded deadline guard: {elapsed:.2f}s")
            self.assertEqual(body["meta"]["llm_deadline_seconds"], 0.6)
            self.assertEqual(len(body["clauses"]), 3)
            for c in body["clauses"]:
                self.assertEqual(c["source"], "llm_failed")
                self.assertEqual(c["llm_error"], "deadline_exceeded")
                self.assertEqual(c["tip"], rules.FIXED_TIPS["Deposit"])
        finally:
            app.MAX_REQUEST_LLM_SECONDS = orig_cap
            app.LAMBDA_DEADLINE_BUFFER_S = orig_buf


if __name__ == "__main__":
    unittest.main()
