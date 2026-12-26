"""Authenticated AWS SES support message endpoint for OpenClause Lambda."""

import json
import logging
import os
import threading
import time

import auth

logger = logging.getLogger(__name__)
if not logger.handlers:
    logger.setLevel(logging.INFO)

MIN_SUBJECT_LEN = 3
MAX_SUBJECT_LEN = 120
MIN_MESSAGE_LEN = 10
MAX_MESSAGE_LEN = 2000
WINDOW_SECONDS = 3600

_RATE_LOCK = threading.Lock()
_SEND_TIMESTAMPS: dict[str, list[float]] = {}
_SES_CLIENT = None


def _max_per_hour() -> int:
    try:
        return max(1, int(os.environ.get("SUPPORT_MAX_PER_HOUR", "3")))
    except ValueError:
        return 3


def _get_support_email() -> str:
    return (os.environ.get("SUPPORT_EMAIL") or "").strip()


def _get_from_email() -> str:
    return (os.environ.get("SUPPORT_FROM_EMAIL") or _get_support_email()).strip()


def _get_ses_client():
    global _SES_CLIENT
    if _SES_CLIENT is None:
        import boto3

        region = (os.environ.get("AWS_REGION") or os.environ.get("COGNITO_REGION") or "ap-south-1").strip()
        _SES_CLIENT = boto3.client("ses", region_name=region)
    return _SES_CLIENT


def _json_resp(code: int, payload: dict, cookies: list[str] | None = None) -> dict:
    resp = {
        "statusCode": code,
        "headers": {
            **auth.SECURITY_HEADERS,
            "content-type": "application/json",
            "cache-control": "no-store",
        },
        "body": json.dumps(payload),
    }
    if cookies:
        resp["cookies"] = cookies
    return resp


def _check_and_record_rate(user_email: str) -> bool:
    """Thread-safe per-user sliding-window send limit (returns True if allowed)."""
    key = user_email.strip().lower()
    now = time.monotonic()
    cutoff = now - WINDOW_SECONDS
    limit = _max_per_hour()
    with _RATE_LOCK:
        recent = [ts for ts in _SEND_TIMESTAMPS.get(key, []) if ts > cutoff]
        if len(recent) >= limit:
            _SEND_TIMESTAMPS[key] = recent
            return False
        recent.append(now)
        _SEND_TIMESTAMPS[key] = recent
        return True


def _reset_rate_limiter() -> None:
    """Clear in-memory rate limit counters (used by unit tests)."""
    with _RATE_LOCK:
        _SEND_TIMESTAMPS.clear()


def _error_code(exc: Exception) -> str:
    resp = getattr(exc, "response", None)
    if isinstance(resp, dict):
        return str(resp.get("Error", {}).get("Code", ""))
    return type(exc).__name__


def handle_support(event: dict) -> dict:
    """Handle POST /support: require login, rate limit, send via SES to SUPPORT_EMAIL."""
    user, refresh_cookies, auth_err = auth.require_session(event)
    if auth_err is not None:
        return auth_err

    support_email = _get_support_email()
    from_email = _get_from_email()
    if not support_email or not from_email:
        return _json_resp(
            503,
            {"error": "Support messaging is not configured yet. Please try again later."},
            cookies=refresh_cookies,
        )

    data, parse_err = auth._parse_json_body(event)
    if parse_err is not None:
        return parse_err

    subject = " ".join(str(data.get("subject") or "").split())
    message = str(data.get("message") or "").strip()

    if len(subject) < MIN_SUBJECT_LEN or len(subject) > MAX_SUBJECT_LEN:
        return _json_resp(
            400,
            {"error": f"Subject must be between {MIN_SUBJECT_LEN} and {MAX_SUBJECT_LEN} characters."},
            cookies=refresh_cookies,
        )
    if len(message) < MIN_MESSAGE_LEN or len(message) > MAX_MESSAGE_LEN:
        return _json_resp(
            400,
            {"error": f"Message must be between {MIN_MESSAGE_LEN} and {MAX_MESSAGE_LEN} characters."},
            cookies=refresh_cookies,
        )

    reply_to = (user.get("email") or "").strip().lower()
    user_name = (user.get("name") or reply_to or "User").strip()
    if not reply_to:
        return _json_resp(
            400,
            {"error": "Your account does not have a verified email address for replies."},
            cookies=refresh_cookies,
        )

    if not _check_and_record_rate(reply_to):
        return _json_resp(
            429,
            {"error": f"You can send up to {_max_per_hour()} support messages per hour. Please try again later."},
            cookies=refresh_cookies,
        )

    body_text = (
        f"Support message from OpenClause\n"
        f"Sender: {user_name} <{reply_to}>\n"
        f"Subject: {subject}\n"
        f"\n{message}\n"
    )

    try:
        ses = _get_ses_client()
        ses.send_email(
            Source=from_email,
            Destination={"ToAddresses": [support_email]},
            ReplyToAddresses=[reply_to],
            Message={
                "Subject": {"Data": f"[OpenClause Support] {subject}", "Charset": "UTF-8"},
                "Body": {"Text": {"Data": body_text, "Charset": "UTF-8"}},
            },
        )
        return _json_resp(
            200,
            {"ok": True, "message": "Your message has been sent. We'll reply to your account email."},
            cookies=refresh_cookies,
        )
    except Exception as exc:
        logger.warning("SUPPORT_ERROR code=%s", _error_code(exc))
        return _json_resp(
            502,
            {"error": "Could not send your message right now. Please try again later."},
            cookies=refresh_cookies,
        )
