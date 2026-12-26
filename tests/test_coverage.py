"""Unit tests for Phase 1 topic coverage check (src/coverage.py)."""

import json
import sys
import unittest
from pathlib import Path

SRC_DIR = Path(__file__).resolve().parent.parent / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

import app
import coverage
from demo_agreement import DEMO_AGREEMENT_TEXT


class TestTopicCoverage(unittest.TestCase):
    def test_exact_seven_topics_and_no_missing_wording(self):
        res = coverage.check_topic_coverage("One covered parking slot is assigned for the tenant vehicle.")
        ids = [t["id"] for t in res]
        self.assertEqual(
            ids,
            [
                "deposit_amount",
                "refund_timeline",
                "notice_period",
                "lock_in",
                "rent_increase",
                "repairs",
                "termination",
            ],
        )
        for item in res:
            self.assertFalse(item["found"])
            self.assertEqual(item["status"], "not found in the text we read")
            self.assertNotIn("missing", json.dumps(item).lower())

    def test_partial_agreement_reports_only_absent_topics(self):
        sample = (
            "1. The tenant shall pay a security deposit of Rs. 40,000 before moving in.\n\n"
            "2. Either party may give one month written notice to vacate."
        )
        res = {t["id"]: t for t in coverage.check_topic_coverage(sample)}
        self.assertTrue(res["deposit_amount"]["found"])
        self.assertTrue(res["notice_period"]["found"])
        self.assertFalse(res["refund_timeline"]["found"])
        self.assertFalse(res["lock_in"]["found"])
        self.assertFalse(res["rent_increase"]["found"])
        self.assertFalse(res["repairs"]["found"])
        self.assertFalse(res["termination"]["found"])

    def test_deposit_without_amount_marks_deposit_amount_not_found(self):
        res = {t["id"]: t for t in coverage.check_topic_coverage("The deposit shall be held by the owner.")}
        self.assertFalse(res["deposit_amount"]["found"])
        self.assertEqual(res["deposit_amount"]["status"], "not found in the text we read")

    def test_demo_endpoint_includes_topic_coverage_metadata(self):
        resp = app.handler({"requestContext": {"http": {"method": "POST", "path": "/demo"}}}, None)
        self.assertEqual(resp["statusCode"], 200)
        meta = json.loads(resp["body"])["meta"]
        self.assertEqual(len(meta["topic_coverage"]), 7)
        self.assertEqual(meta["topics_not_found"], [])
        self.assertTrue(all(t["found"] for t in meta["topic_coverage"]))
        # Sanity check direct helper on demo text
        self.assertEqual(
            [t["id"] for t in coverage.check_topic_coverage(DEMO_AGREEMENT_TEXT) if not t["found"]],
            [],
        )


if __name__ == "__main__":
    unittest.main()
