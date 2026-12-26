"""Unit tests for Phase 3 basic heuristic rule checks (src/extra_rules.py)."""

import json
import sys
import unittest
from pathlib import Path

SRC_DIR = Path(__file__).resolve().parent.parent / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

import app
from extra_rules import EXTRA_RULE_DISCLAIMER, run_extra_rule_checks


def make_demo_event():
    return {
        "requestContext": {"http": {"method": "POST", "path": "/demo"}},
        "headers": {},
        "body": "{}",
    }


class TestExtraRules(unittest.TestCase):
    def test_detects_late_fee_owner_entry_and_guest_restrictions(self):
        clauses = [
            "1. Late Payment: If rent is delayed, the Licensee shall pay a penalty of Rs. 500 for each day of delay, without any maximum limit.",
            "2. Entry by Owner: The Licensor shall retain a key and may enter the premises at any time of day or night without informing the Licensee.",
            "3. Guests: No visitor or relative of the Licensee shall stay overnight without prior written approval from the Licensor.",
        ]
        findings = run_extra_rule_checks(clauses)
        by_cat = {f["category"]: f for f in findings}
        self.assertEqual(set(by_cat.keys()), {"late_fee", "owner_entry", "guest_restrictions"})
        for item in findings:
            self.assertFalse(item["model_tested"])
            self.assertEqual(item["source"], "basic_rule_check")
            self.assertIn("not model-tested", item["status_label"].lower())
            self.assertEqual(item["severity"], "caution")

    def test_owner_entry_with_notice_is_info_not_caution(self):
        clauses = [
            "1. Inspection: The Licensor may inspect the premises at a reasonable time after giving at least twenty four hours notice to the Licensee."
        ]
        findings = run_extra_rule_checks(clauses)
        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0]["category"], "owner_entry")
        self.assertEqual(findings[0]["severity"], "info")
        self.assertFalse(findings[0]["model_tested"])

    def test_late_fee_with_cap_is_info(self):
        clauses = [
            "1. Late payment of rent attracts a flat late fee of Rs. 200 after a 7-day grace period."
        ]
        findings = run_extra_rule_checks(clauses)
        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0]["category"], "late_fee")
        self.assertEqual(findings[0]["severity"], "info")
        self.assertFalse(findings[0]["model_tested"])

    def test_unrelated_clauses_do_not_trigger(self):
        clauses = [
            "1. Monthly Rent: The Licensee shall pay a monthly rent of Rs. 18,000 on or before the fifth day of each month.",
            "2. Parking: The Licensee may use one covered two wheeler parking space allotted to the flat.",
            "3. Disputes: Any dispute arising from this agreement shall first be discussed in good faith.",
        ]
        self.assertEqual(run_extra_rule_checks(clauses), [])

    def test_demo_endpoint_includes_extra_rule_checks_without_changing_model_output(self):
        res = app.handler(make_demo_event(), None)
        self.assertEqual(res["statusCode"], 200)
        data = json.loads(res["body"])
        self.assertEqual(len(data["clauses"]), 24)

        # Confirm model + 6-category rule counts on demo_rent_agreement.pdf remain unchanged.
        counts = {}
        for c in data["clauses"]:
            counts[c["risk"]] = counts.get(c["risk"], 0) + 1
        self.assertEqual(counts.get("high"), 3)
        self.assertEqual(counts.get("needs_review"), 11)
        self.assertEqual(counts.get("check"), 5)
        self.assertEqual(counts.get("none"), 5)

        meta = data["meta"]
        self.assertEqual(meta["extra_rule_disclaimer"], EXTRA_RULE_DISCLAIMER)
        findings = meta["extra_rule_checks"]
        found_pairs = {(f["category"], f["clause_number"]) for f in findings}
        self.assertIn(("late_fee", 10), found_pairs)
        self.assertIn(("owner_entry", 18), found_pairs)
        self.assertIn(("owner_entry", 19), found_pairs)
        self.assertIn(("guest_restrictions", 21), found_pairs)
        for item in findings:
            self.assertFalse(item["model_tested"])
            self.assertIn("not model-tested", item["status_label"].lower())


if __name__ == "__main__":
    unittest.main()
