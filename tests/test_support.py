"""Unit tests for authenticated AWS SES support endpoint in src/support.py."""

import json
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

SRC_DIR = Path(__file__).resolve().parent.parent / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

import app
import auth
import support


def make_support_event(body: dict | None = None, headers: dict | None = None, cookies: list[str] | None = None):
    ev = {
        "requestContext": {"http": {"method": "POST", "path": "/support"}},
        "headers": headers or {},
    }
    if body is not None:
        ev["body"] = json.dumps(body)
    if cookies is not None:
        ev["cookies"] = cookies
    return ev


class TestSupportEndpoint(unittest.TestCase):
    def setUp(self):
        self._orig_require = auth.require_session
        self._orig_env = {
            "SUPPORT_EMAIL": os.environ.get("SUPPORT_EMAIL"),
            "SUPPORT_FROM_EMAIL": os.environ.get("SUPPORT_FROM_EMAIL"),
            "SUPPORT_MAX_PER_HOUR": os.environ.get("SUPPORT_MAX_PER_HOUR"),
        }
        os.environ["SUPPORT_EMAIL"] = "owner-secret@example.com"
        os.environ["SUPPORT_FROM_EMAIL"] = "verified-sender@example.com"
        os.environ["SUPPORT_MAX_PER_HOUR"] = "3"
        support._reset_rate_limiter()
        self.fake_ses = mock.MagicMock()
        support._SES_CLIENT = self.fake_ses
        auth.require_session = lambda _e: (
            {"name": "Asha Rao", "email": "asha@example.com", "emailVerified": True},
            None,
            None,
        )

    def tearDown(self):
        auth.require_session = self._orig_require
        support._SES_CLIENT = None
        support._reset_rate_limiter()
        for k, v in self._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def test_requires_login(self):
        auth.require_session = self._orig_require
        with mock.patch.dict(os.environ, {"COGNITO_USER_POOL_ID": "pool", "COGNITO_CLIENT_ID": "cid"}):
            res = app.handler(
                make_support_event({"subject": "Need help", "message": "Hello, I have a question about my report."}),
                None,
            )
        self.assertEqual(res["statusCode"], 401)
        self.assertTrue(json.loads(res["body"])["requiresAuth"])
        self.fake_ses.send_email.assert_not_called()

    def test_unconfigured_support_email_fails_closed_503(self):
        os.environ.pop("SUPPORT_EMAIL", None)
        res = app.handler(
            make_support_event({"subject": "Help", "message": "Hello, testing unconfigured support endpoint."}),
            None,
        )
        self.assertEqual(res["statusCode"], 503)
        self.fake_ses.send_email.assert_not_called()

    def test_validates_subject_and_message_length(self):
        too_short_subj = app.handler(
            make_support_event({"subject": "Hi", "message": "This is a valid message body."}),
            None,
        )
        self.assertEqual(too_short_subj["statusCode"], 400)

        too_short_msg = app.handler(
            make_support_event({"subject": "Valid subject", "message": "Short"}),
            None,
        )
        self.assertEqual(too_short_msg["statusCode"], 400)

        too_long_msg = app.handler(
            make_support_event({"subject": "Valid subject", "message": "x" * 2001}),
            None,
        )
        self.assertEqual(too_long_msg["statusCode"], 400)
        self.fake_ses.send_email.assert_not_called()

    def test_sends_via_ses_with_account_reply_to_and_hides_recipient(self):
        res = app.handler(
            make_support_event(
                {
                    "subject": "Question about clause 5",
                    "message": "Could you clarify how deposit forfeiture is flagged?",
                    # Attempted spoofed reply-to must be ignored completely
                    "email": "spoofed@evil.example",
                    "replyTo": "spoofed@evil.example",
                }
            ),
            None,
        )
        self.assertEqual(res["statusCode"], 200)
        self.assertTrue(json.loads(res["body"])["ok"])
        self.assertNotIn("owner-secret@example.com", res["body"])
        self.assertEqual(res["headers"]["cache-control"], "no-store")
        self.fake_ses.send_email.assert_called_once()
        kwargs = self.fake_ses.send_email.call_args.kwargs
        self.assertEqual(kwargs["Destination"]["ToAddresses"], ["owner-secret@example.com"])
        self.assertEqual(kwargs["ReplyToAddresses"], ["asha@example.com"])
        self.assertNotIn("spoofed@evil.example", json.dumps(kwargs))

    def test_rate_limits_per_user(self):
        for i in range(3):
            res = app.handler(
                make_support_event({"subject": f"Query {i}", "message": "Valid question body for rate limit test."}),
                None,
            )
            self.assertEqual(res["statusCode"], 200)

        blocked = app.handler(
            make_support_event({"subject": "Query 4", "message": "This fourth message must be rate limited."}),
            None,
        )
        self.assertEqual(blocked["statusCode"], 429)
        self.assertEqual(self.fake_ses.send_email.call_count, 3)

        # Different user is not blocked
        auth.require_session = lambda _e: (
            {"name": "Vikram", "email": "vikram@example.com", "emailVerified": True},
            None,
            None,
        )
        other = app.handler(
            make_support_event({"subject": "Other user", "message": "This message is from a different user."}),
            None,
        )
        self.assertEqual(other["statusCode"], 200)

    def test_ses_error_returns_real_502(self):
        self.fake_ses.send_email.side_effect = RuntimeError("SES sandbox rejection")
        res = app.handler(
            make_support_event({"subject": "Help", "message": "Testing real SES failure response."}),
            None,
        )
        self.assertEqual(res["statusCode"], 502)
        self.assertIn("Could not send", json.loads(res["body"])["error"])
        self.assertNotIn("owner-secret@example.com", res["body"])


if __name__ == "__main__":
    unittest.main()
