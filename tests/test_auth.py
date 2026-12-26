"""Unit tests for hardened AWS Cognito authentication routes in src/auth.py and src/app.py."""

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


class FakeClientError(Exception):
    def __init__(self, code: str, message: str = "error"):
        super().__init__(message)
        self.response = {"Error": {"Code": code, "Message": message}}


def make_event(method: str, path: str, body: dict | None = None, headers: dict | None = None, cookies: list[str] | None = None):
    ev = {
        "requestContext": {"http": {"method": method, "path": path}},
        "headers": headers or {},
    }
    if body is not None:
        ev["body"] = json.dumps(body)
    if cookies is not None:
        ev["cookies"] = cookies
    return ev


class TestCognitoAuth(unittest.TestCase):
    def setUp(self):
        self._orig_env = {
            "COGNITO_USER_POOL_ID": os.environ.get("COGNITO_USER_POOL_ID"),
            "COGNITO_CLIENT_ID": os.environ.get("COGNITO_CLIENT_ID"),
            "COGNITO_REGION": os.environ.get("COGNITO_REGION"),
            "AUTH_COOKIE_SECURE": os.environ.get("AUTH_COOKIE_SECURE"),
        }
        os.environ["COGNITO_USER_POOL_ID"] = "ap-south-1_TestPool"
        os.environ["COGNITO_CLIENT_ID"] = "test-client-id-123"
        os.environ["COGNITO_REGION"] = "ap-south-1"
        os.environ["AUTH_COOKIE_SECURE"] = "1"
        self.fake = mock.MagicMock()
        auth._COGNITO_CLIENT = self.fake

    def tearDown(self):
        auth._COGNITO_CLIENT = None
        for k, v in self._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def test_unconfigured_fails_closed_503(self):
        os.environ.pop("COGNITO_USER_POOL_ID", None)
        res = app.handler(make_event("GET", "/auth/me"), None)
        self.assertEqual(res["statusCode"], 503)
        self.assertEqual(res["headers"]["cache-control"], "no-store")
        self.assertEqual(res["headers"]["x-content-type-options"], "nosniff")

    def test_signup_validation_and_success(self):
        # Weak password rejected before calling Cognito
        bad = app.handler(
            make_event("POST", "/auth/signup", {"name": "Asha Rao", "email": "asha@example.com", "password": "weak"}),
            None,
        )
        self.assertEqual(bad["statusCode"], 400)
        self.fake.sign_up.assert_not_called()

        # Valid signup
        self.fake.sign_up.return_value = {"UserConfirmed": False}
        res = app.handler(
            make_event(
                "POST",
                "/auth/signup",
                {"name": "Asha Rao", "email": "  ASHA@Example.com ", "password": "StrongPassword1"},
            ),
            None,
        )
        self.assertEqual(res["statusCode"], 201)
        data = json.loads(res["body"])
        self.assertTrue(data["ok"])
        self.assertTrue(data["needsConfirmation"])
        self.assertEqual(data["email"], "asha@example.com")
        self.fake.sign_up.assert_called_once()
        self.assertEqual(self.fake.sign_up.call_args.kwargs["Username"], "asha@example.com")

    def test_login_generic_error_prevents_enumeration(self):
        for err_code in ("NotAuthorizedException", "UserNotFoundException"):
            self.fake.initiate_auth.side_effect = FakeClientError(err_code, "secret detail")
            res = app.handler(
                make_event("POST", "/auth/login", {"email": "user@example.com", "password": "WrongPassword1"}),
                None,
            )
            self.assertEqual(res["statusCode"], 401)
            body = json.loads(res["body"])
            self.assertEqual(body["error"], "Invalid email or password.")
            self.assertNotIn("secret detail", res["body"])

    def test_login_unconfirmed_returns_403_needs_confirmation(self):
        self.fake.initiate_auth.side_effect = FakeClientError("UserNotConfirmedException")
        res = app.handler(
            make_event("POST", "/auth/login", {"email": "new@example.com", "password": "StrongPassword1"}),
            None,
        )
        self.assertEqual(res["statusCode"], 403)
        data = json.loads(res["body"])
        self.assertTrue(data["needsConfirmation"])
        self.assertEqual(data["email"], "new@example.com")

    def test_login_sets_httponly_secure_cookies_and_hides_tokens(self):
        self.fake.initiate_auth.return_value = {
            "AuthenticationResult": {
                "AccessToken": "ACCESS_SECRET_TOKEN",
                "RefreshToken": "REFRESH_SECRET_TOKEN",
            }
        }
        self.fake.get_user.return_value = {
            "UserAttributes": [
                {"Name": "name", "Value": "Asha Rao"},
                {"Name": "email", "Value": "asha@example.com"},
                {"Name": "email_verified", "Value": "true"},
            ]
        }
        res = app.handler(
            make_event("POST", "/auth/login", {"email": "asha@example.com", "password": "StrongPassword1"}),
            None,
        )
        self.assertEqual(res["statusCode"], 200)
        # Raw tokens must NOT appear in JSON body
        self.assertNotIn("ACCESS_SECRET_TOKEN", res["body"])
        self.assertNotIn("REFRESH_SECRET_TOKEN", res["body"])
        cookies = "\n".join(res.get("cookies") or [])
        self.assertIn("kc_access=ACCESS_SECRET_TOKEN", cookies)
        self.assertIn("kc_refresh=REFRESH_SECRET_TOKEN", cookies)
        self.assertIn("HttpOnly", cookies)
        self.assertIn("Secure", cookies)
        self.assertIn("SameSite=Lax", cookies)

    def test_me_refreshes_expired_access_token(self):
        self.fake.get_user.side_effect = [
            FakeClientError("NotAuthorizedException"),
            {
                "UserAttributes": [
                    {"Name": "name", "Value": "Asha Rao"},
                    {"Name": "email", "Value": "asha@example.com"},
                    {"Name": "email_verified", "Value": "true"},
                ]
            },
        ]
        self.fake.initiate_auth.return_value = {
            "AuthenticationResult": {"AccessToken": "NEW_ACCESS_TOKEN"}
        }
        res = app.handler(
            make_event(
                "GET",
                "/auth/me",
                cookies=["kc_access=EXPIRED_TOKEN", "kc_refresh=VALID_REFRESH"],
            ),
            None,
        )
        self.assertEqual(res["statusCode"], 200)
        data = json.loads(res["body"])
        self.assertTrue(data["authenticated"])
        self.assertEqual(data["user"]["email"], "asha@example.com")
        self.assertIn("kc_access=NEW_ACCESS_TOKEN", "\n".join(res.get("cookies") or []))

    def test_logout_revokes_token_and_clears_cookies(self):
        res = app.handler(
            make_event("POST", "/auth/logout", cookies=["kc_access=A", "kc_refresh=R"]),
            None,
        )
        self.assertEqual(res["statusCode"], 200)
        self.fake.revoke_token.assert_called_once_with(Token="R", ClientId="test-client-id-123")
        cookies = "\n".join(res.get("cookies") or [])
        self.assertIn("kc_access=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0", cookies)
        self.assertIn("kc_refresh=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0", cookies)

    def test_forgot_password_generic_on_unknown_user(self):
        self.fake.forgot_password.side_effect = FakeClientError("UserNotFoundException")
        res = app.handler(
            make_event("POST", "/auth/forgot", {"email": "nobody@example.com"}),
            None,
        )
        self.assertEqual(res["statusCode"], 200)
        self.assertIn("If an account exists", json.loads(res["body"])["message"])

    def test_reset_password_validates_code_and_password(self):
        bad = app.handler(
            make_event(
                "POST",
                "/auth/reset",
                {"email": "asha@example.com", "code": "abc", "newPassword": "StrongPassword1"},
            ),
            None,
        )
        self.assertEqual(bad["statusCode"], 400)
        res = app.handler(
            make_event(
                "POST",
                "/auth/reset",
                {"email": "asha@example.com", "code": "123456", "newPassword": "StrongPassword1"},
            ),
            None,
        )
        self.assertEqual(res["statusCode"], 200)
        self.fake.confirm_forgot_password.assert_called_once()

    def test_csrf_cross_site_blocked(self):
        res = app.handler(
            make_event(
                "POST",
                "/auth/login",
                {"email": "asha@example.com", "password": "StrongPassword1"},
                headers={"host": "kirayacheck.example", "origin": "https://evil.example"},
            ),
            None,
        )
        self.assertEqual(res["statusCode"], 403)
        self.fake.initiate_auth.assert_not_called()

    def test_confirm_and_resend(self):
        r1 = app.handler(
            make_event("POST", "/auth/confirm", {"email": "asha@example.com", "code": "654321"}),
            None,
        )
        self.assertEqual(r1["statusCode"], 200)
        self.fake.confirm_sign_up.assert_called_once()

        r2 = app.handler(
            make_event("POST", "/auth/resend", {"email": "asha@example.com"}),
            None,
        )
        self.assertEqual(r2["statusCode"], 200)
        self.fake.resend_confirmation_code.assert_called_once()

    def test_analyze_requires_session_for_text_and_pdf(self):
        for payload in ({"text": "1. The deposit shall be forfeited."}, {"pdf": "JVBERi0xLjQ="}):
            res = app.handler(make_event("POST", "/", payload), None)
            self.assertEqual(res["statusCode"], 401)
            body = json.loads(res["body"])
            self.assertTrue(body["requiresAuth"])

    def test_analyze_allows_authenticated_session_and_rotates_cookie(self):
        self.fake.get_user.side_effect = [
            FakeClientError("NotAuthorizedException"),
            {
                "UserAttributes": [
                    {"Name": "name", "Value": "Asha Rao"},
                    {"Name": "email", "Value": "asha@example.com"},
                    {"Name": "email_verified", "Value": "true"},
                ]
            },
        ]
        self.fake.initiate_auth.return_value = {"AuthenticationResult": {"AccessToken": "ROTATED_ACCESS"}}
        with mock.patch("agents.predict", return_value={"type": "Deposit", "risk": "high", "confidence": 0.99}), \
             mock.patch.dict(os.environ, {"LLM_API_KEY": ""}):
            res = app.handler(
                make_event(
                    "POST",
                    "/",
                    {"text": "1. The security deposit shall be forfeited if the tenant leaves early."},
                    cookies=["kc_access=OLD_ACCESS", "kc_refresh=VALID_REFRESH"],
                ),
                None,
            )
        self.assertEqual(res["statusCode"], 200)
        data = json.loads(res["body"])
        self.assertEqual(len(data["clauses"]), 1)
        self.assertFalse(data["meta"]["demo"])
        self.assertIn("kc_access=ROTATED_ACCESS", "\n".join(res.get("cookies") or []))

    def test_demo_requires_no_login_no_llm_and_uses_24_real_clauses(self):
        os.environ.pop("COGNITO_USER_POOL_ID", None)
        with mock.patch.dict(os.environ, {"LLM_API_KEY": "should-never-be-called"}), \
             mock.patch("agents._call_llm", side_effect=AssertionError("LLM must NEVER be called for /demo")):
            res = app.handler(
                make_event(
                    "POST",
                    "/demo",
                    # Attempt to sneak user text in — server must ignore it and use demo_rent_agreement.pdf
                    {"text": "1. Custom injected text should be ignored completely by demo route."},
                ),
                None,
            )
        self.assertEqual(res["statusCode"], 200)
        data = json.loads(res["body"])
        self.assertTrue(data["meta"]["demo"])
        self.assertFalse(data["meta"]["llm_enabled"])
        self.assertEqual(data["meta"]["llm_calls_used"], 0)
        self.assertEqual(len(data["clauses"]), 24)
        self.assertIn("Term: The license shall run for eleven months", data["clauses"][0]["text"])
        self.assertIn("Signatures: Signed by the Licensor and the Licensee", data["clauses"][23]["text"])
        self.assertTrue(all(c["source"] == "classifier" for c in data["clauses"]))
        self.assertNotIn("Custom injected text", res["body"])

    def test_lambda_function_url_v2_cookie_roundtrip(self):
        # Exact AWS Lambda Function URL Payload format v2.0 shape
        event = {
            "version": "2.0",
            "routeKey": "$default",
            "rawPath": "/auth/me",
            "headers": {
                "host": "abc123.lambda-url.ap-south-1.on.aws",
                "origin": "https://abc123.lambda-url.ap-south-1.on.aws",
                "sec-fetch-site": "same-origin",
            },
            "cookies": ["kc_access=tok.part1.part2==", "kc_refresh=ref_tok_123"],
            "requestContext": {
                "domainName": "abc123.lambda-url.ap-south-1.on.aws",
                "http": {"method": "GET", "path": "/auth/me"},
            },
        }
        self.fake.get_user.return_value = {
            "UserAttributes": [
                {"Name": "name", "Value": "Demo User"},
                {"Name": "email", "Value": "demo@example.com"},
                {"Name": "email_verified", "Value": "true"},
            ]
        }
        res = app.handler(event, None)
        self.assertEqual(res["statusCode"], 200)
        self.fake.get_user.assert_called_once_with(AccessToken="tok.part1.part2==")
        self.assertTrue(json.loads(res["body"])["authenticated"])

        # Login response emits top-level `cookies` list for Function URL v2
        login_event = {
            "version": "2.0",
            "rawPath": "/auth/login",
            "headers": {
                "origin": "https://abc123.lambda-url.ap-south-1.on.aws",
                "sec-fetch-site": "same-origin",
            },
            "requestContext": {
                "domainName": "abc123.lambda-url.ap-south-1.on.aws",
                "http": {"method": "POST", "path": "/auth/login"},
            },
            "body": json.dumps({"email": "demo@example.com", "password": "StrongPassword1"}),
        }
        self.fake.initiate_auth.return_value = {
            "AuthenticationResult": {"AccessToken": "A_NEW", "RefreshToken": "R_NEW"}
        }
        login_res = app.handler(login_event, None)
        self.assertEqual(login_res["statusCode"], 200)
        self.assertIsInstance(login_res.get("cookies"), list)
        self.assertEqual(len(login_res["cookies"]), 2)
        for c in login_res["cookies"]:
            self.assertIn("HttpOnly", c)
            self.assertIn("Secure", c)
            self.assertIn("SameSite=Lax", c)
            self.assertIn("Path=/", c)


if __name__ == "__main__":
    unittest.main()
