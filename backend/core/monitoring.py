"""
Error monitoring with Sentry (or GlitchTip, which speaks the same protocol).

Off unless SENTRY_DSN is set (see settings). Nothing personal is sent: Sentry is
told not to collect it (data_collection), and before_send keeps only an
allowlist of request fields and runs everything readable through redact().
"""
import logging

import sentry_sdk
from sentry_sdk.integrations.django import DjangoIntegration
from sentry_sdk.integrations.logging import LoggingIntegration

from core.privacy import redact

# Request headers worth keeping: they help debugging and say nothing about the person.
SAFE_HEADERS = {"user-agent", "content-type", "accept", "accept-language"}


def scrub_event(event, hint):
    """before_send: the last stop before an event leaves the server."""
    request = event.get("request")
    if request:
        # Allowlist: anything not named here (body, cookies, query string, new
        # headers we haven't thought of) is dropped.
        kept = {"method": request.get("method"), "url": redact(request.get("url"))}
        headers = {k: v for k, v in (request.get("headers") or {}).items() if k.lower() in SAFE_HEADERS}
        if headers:
            kept["headers"] = headers
        event["request"] = kept

    for exception in (event.get("exception") or {}).get("values", []):
        exception["value"] = redact(exception.get("value"))
        for frame in (exception.get("stacktrace") or {}).get("frames", []):
            frame.pop("vars", None)  # also off in data_collection; belt and braces

    logentry = event.get("logentry")
    if logentry:
        logentry["message"] = redact(logentry.get("message"))
        logentry["formatted"] = redact(logentry.get("formatted"))
        logentry.pop("params", None)  # the %s values, e.g. an email passed to a log call
    if isinstance(event.get("message"), str):
        event["message"] = redact(event["message"])

    event["transaction"] = redact(event.get("transaction"))
    event.pop("user", None)
    event.pop("extra", None)

    breadcrumbs = event.get("breadcrumbs")
    if breadcrumbs and breadcrumbs.get("values"):
        # scrub_breadcrumb returns None for a breadcrumb that must go (SQL); keep only the others.
        breadcrumbs["values"] = [crumb for crumb in breadcrumbs["values"] if scrub_breadcrumb(crumb, None)]
    return event


def scrub_breadcrumb(crumb, hint):
    """before_breadcrumb: drop SQL entirely, keep only the redacted message of the rest."""
    if crumb.get("category") == "query":
        return None
    crumb["message"] = redact(crumb.get("message"))
    crumb.pop("data", None)
    return crumb


def sentry_options(*, dsn, environment, traces_sample_rate):
    return {
        "dsn": dsn,
        "environment": environment,
        "traces_sample_rate": traces_sample_rate,
        "data_collection": {
            "user_info": False,
            "cookies": {"mode": "off"},
            "http_headers": {"request": {"mode": "allowlist", "terms": sorted(SAFE_HEADERS)}},
            "http_bodies": [],
            "url_query_params": {"mode": "off"},
            "database_query_data": False,
            "stack_frame_variables": False,  # locals hide the most personal data; the trace is enough
        },
        "integrations": [
            DjangoIntegration(),
            # Errors logged with logger.exception/error become events (e.g. a failed
            # email); INFO becomes breadcrumbs. Sentry's separate "Logs" product
            # (every log line shipped to Sentry) stays off: level=None.
            LoggingIntegration(level=None, event_level=logging.ERROR, breadcrumb_level=logging.INFO),
        ],
        "before_send": scrub_event,
        "before_breadcrumb": scrub_breadcrumb,
    }


def init_sentry(**kwargs):
    sentry_sdk.init(**sentry_options(**kwargs))
