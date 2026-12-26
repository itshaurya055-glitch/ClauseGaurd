"""Hardened server-side AWS Cognito authentication routes for OpenClause Lambda."""

import base64
import json
import logging
import os
import re
from http.cookies import SimpleCookie
from urllib.parse import urlparse

logger = logging.getLogger(__name__)
if not logger.handlers:
    logger.setLevel(logging.INFO)

ACCESS_COOKIE = "kc_access"
REFRESH_COOKIE = "kc_refresh"
ACCESS_MAX_AGE = 3600  # 1 hour
REFRESH_MAX_AGE = 30 * 24 * 3600  # 30 days
MAX_AUTH_BODY_BYTES = 16 * 1024

_EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s.]+\.[^@\s]{1,253}$")
_CODE_RE = re.compile(r"^\d{6}$")

SECURITY_HEADERS = {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "strict-origin-when-cross-origin",
}

_AUTH_HEADERS = {
    **SECURITY_HEADERS,
    "content-type": "application/json",
    "cache-control": "no-store",
}

_COGNITO_CLIENT = None


def _get_config():
    pool_id = (os.environ.get("COGNITO_USER_POOL_ID") or "").strip()
    client_id = (os.environ.get("COGNITO_CLIENT_ID") or "").strip()
    region = (os.environ.get("COGNITO_REGION") or os.environ.get("AWS_REGION") or "ap-south-1").strip()
    return pool_id, client_id, region


def is_configured() -> bool:
    pool_id, client_id, _ = _get_config()
    return bool(pool_id and client_id)


def _cookie_secure() -> bool:
    return (os.environ.get("AUTH_COOKIE_SECURE") or "1").strip().lower() not in ("0", "false", "no")


def _get_client():
    global _COGNITO_CLIENT
    if _COGNITO_CLIENT is None:
        import boto3  # built into AWS Lambda Python 3.12 runtime

        _, _, region = _get_config()
        _COGNITO_CLIENT = boto3.client("cognito-idp", region_name=region)
    return _COGNITO_CLIENT


def _json_resp(code: int, payload: dict, cookies: list[str] | None = None) -> dict:
    resp = {
        "statusCode": code,
        "headers": dict(_AUTH_HEADERS),
        "body": json.dumps(payload),
    }
    if cookies:
        resp["cookies"] = cookies
    return resp


def _format_cookie(name: str, value: str, max_age: int) -> str:
    parts = [
        f"{name}={value}",
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
        f"Max-Age={max_age}",
    ]
    if _cookie_secure():
        parts.append("Secure")
    return "; ".join(parts)


def _clear_cookies() -> list[str]:
    return [
        _format_cookie(ACCESS_COOKIE, "", 0),
        _format_cookie(REFRESH_COOKIE, "", 0),
    ]


def _parse_cookies(event: dict) -> dict[str, str]:
    """Parse cookies from Lambda Function URL v2 events (top-level list and Cookie header)."""
    out: dict[str, str] = {}
    for raw in event.get("cookies") or []:
        if not isinstance(raw, str) or "=" not in raw:
            continue
        k, v = raw.split("=", 1)
        k = k.strip()
        if k:
            out[k] = v.strip()
    headers = _headers_lower(event)
    header_cookie = headers.get("cookie")
    if header_cookie:
        for part in header_cookie.split(";"):
            if "=" not in part:
                continue
            k, v = part.split("=", 1)
            k = k.strip()
            if k:
                out.setdefault(k, v.strip())
    return out


def _headers_lower(event: dict) -> dict[str, str]:
    return {str(k).lower(): str(v) for k, v in (event.get("headers") or {}).items()}


def _check_csrf(event: dict) -> bool:
    headers = _headers_lower(event)
    sec_fetch = headers.get("sec-fetch-site", "").lower()
    if sec_fetch == "cross-site":
        return False
    origin = headers.get("origin", "").strip()
    if origin:
        req_ctx = event.get("requestContext") or {}
        host = headers.get("x-forwarded-host") or headers.get("host") or req_ctx.get("domainName") or ""
        origin_host = urlparse(origin).netloc
        if host and origin_host and origin_host.lower() != host.lower():
            return False
    return True


def _parse_json_body(event: dict) -> tuple[dict | None, dict | None]:
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        try:
            raw_bytes = base64.b64decode(raw)
        except Exception:
            return None, _json_resp(400, {"error": "Invalid request body."})
    else:
        raw_bytes = raw.encode("utf-8") if isinstance(raw, str) else bytes(raw)
    if len(raw_bytes) > MAX_AUTH_BODY_BYTES:
        return None, _json_resp(413, {"error": "Request body too large."})
    try:
        data = json.loads(raw_bytes.decode("utf-8"))
    except Exception:
        return None, _json_resp(400, {"error": "Invalid JSON body."})
    if not isinstance(data, dict):
        return None, _json_resp(400, {"error": "Invalid JSON payload."})
    return data, None


def _normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def _valid_email(email: str) -> bool:
    return bool(email) and len(email) <= 254 and bool(_EMAIL_RE.match(email))


def _validate_password(password: str) -> str | None:
    if not isinstance(password, str) or len(password) < 8:
        return "Password must be at least 8 characters."
    if len(password) > 128:
        return "Password must be 128 characters or fewer."
    if not re.search(r"[a-z]", password):
        return "Password must include at least one lowercase letter."
    if not re.search(r"[A-Z]", password):
        return "Password must include at least one uppercase letter."
    if not re.search(r"\d", password):
        return "Password must include at least one number."
    return None


def _validate_name(name: str) -> str | None:
    cleaned = " ".join((name or "").split())
    if len(cleaned) < 2:
        return "Please enter your full name."
    if len(cleaned) > 100:
        return "Name must be 100 characters or fewer."
    return None


def _error_code(exc: Exception) -> str:
    resp = getattr(exc, "response", None)
    if isinstance(resp, dict):
        return str(resp.get("Error", {}).get("Code", ""))
    return type(exc).__name__


def _extract_user(user_resp: dict) -> dict:
    attrs = {a["Name"]: a.get("Value", "") for a in user_resp.get("UserAttributes") or []}
    email = attrs.get("email", "")
    name = (attrs.get("name") or "").strip()
    if not name and email:
        name = email.split("@")[0].replace(".", " ").replace("_", " ").title()
    return {
        "name": name,
        "email": email,
        "emailVerified": attrs.get("email_verified", "").lower() == "true",
    }


def _handle_signup(event: dict, client, client_id: str) -> dict:
    data, err = _parse_json_body(event)
    if err:
        return err
    name = " ".join(str(data.get("name") or "").split())
    email = _normalize_email(str(data.get("email") or ""))
    password = str(data.get("password") or "")

    name_err = _validate_name(name)
    if name_err:
        return _json_resp(400, {"error": name_err})
    if not _valid_email(email):
        return _json_resp(400, {"error": "Please enter a valid email address."})
    pw_err = _validate_password(password)
    if pw_err:
        return _json_resp(400, {"error": pw_err})

    try:
        res = client.sign_up(
            ClientId=client_id,
            Username=email,
            Password=password,
            UserAttributes=[
                {"Name": "email", "Value": email},
                {"Name": "name", "Value": name},
            ],
        )
        return _json_resp(
            201,
            {
                "ok": True,
                "needsConfirmation": not bool(res.get("UserConfirmed")),
                "email": email,
            },
        )
    except Exception as exc:
        code = _error_code(exc)
        logger.warning("AUTH_ERROR op=signup code=%s", code)
        if code == "UsernameExistsException":
            return _json_resp(409, {"error": "An account with this email already exists. Try logging in."})
        if code == "InvalidPasswordException":
            return _json_resp(400, {"error": "Password does not meet security requirements."})
        if code in ("TooManyRequestsException", "LimitExceededException"):
            return _json_resp(429, {"error": "Too many attempts. Please wait a moment and try again."})
        return _json_resp(400, {"error": "Could not create account. Please check your details and try again."})


def _handle_confirm(event: dict, client, client_id: str) -> dict:
    data, err = _parse_json_body(event)
    if err:
        return err
    email = _normalize_email(str(data.get("email") or ""))
    code = str(data.get("code") or "").strip()
    if not _valid_email(email):
        return _json_resp(400, {"error": "Please enter a valid email address."})
    if not _CODE_RE.match(code):
        return _json_resp(400, {"error": "Enter the 6-digit verification code from your email."})

    try:
        client.confirm_sign_up(ClientId=client_id, Username=email, ConfirmationCode=code)
        return _json_resp(200, {"ok": True})
    except Exception as exc:
        err_code = _error_code(exc)
        logger.warning("AUTH_ERROR op=confirm code=%s", err_code)
        if err_code in ("CodeMismatchException", "ExpiredCodeException"):
            return _json_resp(400, {"error": "Invalid or expired verification code."})
        if err_code in ("TooManyRequestsException", "LimitExceededException"):
            return _json_resp(429, {"error": "Too many attempts. Please wait and try again."})
        return _json_resp(400, {"error": "Could not verify email. Please check the code and try again."})


def _handle_resend(event: dict, client, client_id: str) -> dict:
    data, err = _parse_json_body(event)
    if err:
        return err
    email = _normalize_email(str(data.get("email") or ""))
    if not _valid_email(email):
        return _json_resp(400, {"error": "Please enter a valid email address."})

    try:
        client.resend_confirmation_code(ClientId=client_id, Username=email)
    except Exception as exc:
        err_code = _error_code(exc)
        logger.warning("AUTH_ERROR op=resend code=%s", err_code)
        if err_code in ("TooManyRequestsException", "LimitExceededException"):
            return _json_resp(429, {"error": "Too many requests. Please wait before resending."})
    return _json_resp(
        200,
        {"ok": True, "message": "If an unverified account exists for this email, a new code has been sent."},
    )


def _handle_login(event: dict, client, client_id: str) -> dict:
    data, err = _parse_json_body(event)
    if err:
        return err
    email = _normalize_email(str(data.get("email") or ""))
    password = str(data.get("password") or "")
    if not _valid_email(email) or not password:
        return _json_resp(400, {"error": "Please enter your email and password."})

    try:
        auth_res = client.initiate_auth(
            ClientId=client_id,
            AuthFlow="USER_PASSWORD_AUTH",
            AuthParameters={"USERNAME": email, "PASSWORD": password},
        )
        tokens = auth_res.get("AuthenticationResult") or {}
        access_token = tokens.get("AccessToken") or ""
        refresh_token = tokens.get("RefreshToken") or ""
        if not access_token:
            return _json_resp(401, {"error": "Invalid email or password."})

        user_res = client.get_user(AccessToken=access_token)
        user = _extract_user(user_res)
        cookies = [_format_cookie(ACCESS_COOKIE, access_token, ACCESS_MAX_AGE)]
        if refresh_token:
            cookies.append(_format_cookie(REFRESH_COOKIE, refresh_token, REFRESH_MAX_AGE))
        return _json_resp(200, {"ok": True, "user": user}, cookies=cookies)
    except Exception as exc:
        err_code = _error_code(exc)
        logger.warning("AUTH_ERROR op=login code=%s", err_code)
        if err_code == "UserNotConfirmedException":
            return _json_resp(
                403,
                {
                    "error": "Please verify your email address before logging in.",
                    "needsConfirmation": True,
                    "email": email,
                },
            )
        if err_code in ("TooManyRequestsException", "PasswordResetRequiredException"):
            msg = (
                "Too many failed attempts. Please wait and try again."
                if err_code == "TooManyRequestsException"
                else "Password reset required. Please use Forgot password."
            )
            return _json_resp(429 if err_code == "TooManyRequestsException" else 403, {"error": msg})
        return _json_resp(401, {"error": "Invalid email or password."})


def _validate_session_cookies(event: dict) -> tuple[dict | None, list[str] | None, str]:
    """Validate kc_access cookie (falling back to kc_refresh rotation).

    Returns (user, new_cookies, status) where status is 'ok', 'missing', or 'invalid'.
    """
    cookies = _parse_cookies(event)
    access_token = cookies.get(ACCESS_COOKIE, "")
    refresh_token = cookies.get(REFRESH_COOKIE, "")
    if not access_token and not refresh_token:
        return None, None, "missing"

    _, client_id, _ = _get_config()
    client = _get_client()

    if access_token:
        try:
            user_res = client.get_user(AccessToken=access_token)
            return _extract_user(user_res), None, "ok"
        except Exception as exc:
            logger.info("AUTH_INFO op=session_access code=%s", _error_code(exc))

    if refresh_token:
        try:
            ref_res = client.initiate_auth(
                ClientId=client_id,
                AuthFlow="REFRESH_TOKEN_AUTH",
                AuthParameters={"REFRESH_TOKEN": refresh_token},
            )
            tokens = ref_res.get("AuthenticationResult") or {}
            new_access = tokens.get("AccessToken") or ""
            if new_access:
                user_res = client.get_user(AccessToken=new_access)
                return _extract_user(user_res), [_format_cookie(ACCESS_COOKIE, new_access, ACCESS_MAX_AGE)], "ok"
        except Exception as exc:
            logger.warning("AUTH_ERROR op=session_refresh code=%s", _error_code(exc))

    return None, _clear_cookies(), "invalid"


def require_session(event: dict) -> tuple[dict | None, list[str] | None, dict | None]:
    """Enforce a valid Cognito session on protected server endpoints."""
    if not is_configured():
        return None, None, _json_resp(
            503,
            {
                "error": "Authentication is not configured on this environment yet. Use the sample agreement demo or deploy with AWS SAM.",
                "requiresAuth": True,
            },
        )
    if not _check_csrf(event):
        return None, None, _json_resp(403, {"error": "Cross-site request blocked."})

    user, cookies, status = _validate_session_cookies(event)
    if status == "ok":
        return user, cookies, None
    return None, None, _json_resp(
        401,
        {"error": "Please log in to analyze your own agreement.", "requiresAuth": True},
        cookies=cookies,
    )


def _handle_me(event: dict, client, client_id: str) -> dict:
    user, cookies, status = _validate_session_cookies(event)
    if status == "ok":
        return _json_resp(200, {"authenticated": True, "user": user}, cookies=cookies)
    return _json_resp(200, {"authenticated": False, "user": None}, cookies=cookies)


def _handle_logout(event: dict, client, client_id: str) -> dict:
    cookies = _parse_cookies(event)
    refresh_token = cookies.get(REFRESH_COOKIE, "")
    if refresh_token:
        try:
            client.revoke_token(Token=refresh_token, ClientId=client_id)
        except Exception as exc:
            logger.info("AUTH_INFO op=logout_revoke code=%s", _error_code(exc))
    return _json_resp(200, {"ok": True}, cookies=_clear_cookies())


def _handle_forgot(event: dict, client, client_id: str) -> dict:
    data, err = _parse_json_body(event)
    if err:
        return err
    email = _normalize_email(str(data.get("email") or ""))
    if not _valid_email(email):
        return _json_resp(400, {"error": "Please enter a valid email address."})

    try:
        client.forgot_password(ClientId=client_id, Username=email)
    except Exception as exc:
        err_code = _error_code(exc)
        logger.warning("AUTH_ERROR op=forgot code=%s", err_code)
        if err_code in ("TooManyRequestsException", "LimitExceededException"):
            return _json_resp(429, {"error": "Too many attempts. Please wait and try again."})
    # Generic message prevents user enumeration.
    return _json_resp(
        200,
        {"ok": True, "message": "If an account exists for this email, a reset code has been sent."},
    )


def _handle_reset(event: dict, client, client_id: str) -> dict:
    data, err = _parse_json_body(event)
    if err:
        return err
    email = _normalize_email(str(data.get("email") or ""))
    code = str(data.get("code") or "").strip()
    new_password = str(data.get("newPassword") or "")

    if not _valid_email(email):
        return _json_resp(400, {"error": "Please enter a valid email address."})
    if not _CODE_RE.match(code):
        return _json_resp(400, {"error": "Enter the 6-digit reset code from your email."})
    pw_err = _validate_password(new_password)
    if pw_err:
        return _json_resp(400, {"error": pw_err})

    try:
        client.confirm_forgot_password(
            ClientId=client_id,
            Username=email,
            ConfirmationCode=code,
            Password=new_password,
        )
        return _json_resp(200, {"ok": True}, cookies=_clear_cookies())
    except Exception as exc:
        err_code = _error_code(exc)
        logger.warning("AUTH_ERROR op=reset code=%s", err_code)
        if err_code in ("CodeMismatchException", "ExpiredCodeException"):
            return _json_resp(400, {"error": "Invalid or expired reset code."})
        if err_code in ("TooManyRequestsException", "LimitExceededException"):
            return _json_resp(429, {"error": "Too many attempts. Please wait and try again."})
        return _json_resp(400, {"error": "Could not reset password. Please check your details and try again."})


def dispatch(event: dict, method: str, path: str) -> dict:
    """Route /auth/* requests to AWS Cognito operations."""
    if not is_configured():
        return _json_resp(
            503,
            {
                "error": "Authentication is not configured on this environment yet. Deploy with AWS SAM to enable Cognito."
            },
        )

    if method == "POST" and not _check_csrf(event):
        return _json_resp(403, {"error": "Cross-site request blocked."})

    _, client_id, _ = _get_config()
    client = _get_client()
    norm = path.rstrip("/") or "/"

    if method == "GET" and norm == "/auth/me":
        return _handle_me(event, client, client_id)
    if method == "POST" and norm == "/auth/signup":
        return _handle_signup(event, client, client_id)
    if method == "POST" and norm == "/auth/confirm":
        return _handle_confirm(event, client, client_id)
    if method == "POST" and norm == "/auth/resend":
        return _handle_resend(event, client, client_id)
    if method == "POST" and norm == "/auth/login":
        return _handle_login(event, client, client_id)
    if method == "POST" and norm == "/auth/logout":
        return _handle_logout(event, client, client_id)
    if method == "POST" and norm == "/auth/forgot":
        return _handle_forgot(event, client, client_id)
    if method == "POST" and norm == "/auth/reset":
        return _handle_reset(event, client, client_id)
    return _json_resp(404, {"error": "Not found."})
