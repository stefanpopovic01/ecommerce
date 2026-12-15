"""
Sentry: what leaves the server when something goes wrong.

The end-to-end tests start a real Sentry client with a transport that keeps
events in a list instead of sending them, send a request through Django's real
WSGI application (what gunicorn calls in production), and check the event
exactly as it would have been sent. Not the test client: it bypasses the WSGI
handler, which is where Sentry picks up the request's URL and headers.
"""
import io
import json
from smtplib import SMTPRecipientsRefused

import pytest
import sentry_sdk
from django.core.signals import request_finished, request_started
from django.core.wsgi import get_wsgi_application
from django.db import close_old_connections
from sentry_sdk.transport import Transport

from core.monitoring import scrub_breadcrumb, scrub_event, sentry_options

EMAIL = "kupac@example.com"


class CapturingTransport(Transport):
    def __init__(self, options=None):
        super().__init__(options)
        self.events = []

    def capture_envelope(self, envelope):
        event = envelope.get_event()
        if event is not None:
            self.events.append(event)


@pytest.fixture
def sentry_events():
    transport = CapturingTransport()
    options = sentry_options(dsn="https://public@sentry.invalid/1", environment="test", traces_sample_rate=0.0)
    sentry_sdk.init(**options, transport=transport)
    yield transport.events
    sentry_sdk.init()   # a disabled client again for the other tests


def wsgi_request(method, path, body=None, **headers):
    """One request through the real WSGI application; returns the status line.

    Real requests close the database connection when they start and finish. In a
    test that is the test transaction's connection, so that is switched off here,
    exactly as Django's own test client does."""
    data = json.dumps(body).encode() if body is not None else b""
    environ = {
        "REQUEST_METHOD": method, "PATH_INFO": path, "QUERY_STRING": "",
        "SERVER_NAME": "testserver", "SERVER_PORT": "80", "wsgi.url_scheme": "http",
        "wsgi.input": io.BytesIO(data), "CONTENT_LENGTH": str(len(data)), "CONTENT_TYPE": "application/json",
        "wsgi.errors": io.StringIO(), "wsgi.version": (1, 0),
        "wsgi.multithread": False, "wsgi.multiprocess": False, "wsgi.run_once": False,
        **{"HTTP_" + name.upper(): value for name, value in headers.items()},
    }
    status = []
    request_started.disconnect(close_old_connections)
    request_finished.disconnect(close_old_connections)
    try:
        b"".join(get_wsgi_application()(environ, lambda line, response_headers, *exc: status.append(line)))
    finally:
        request_started.connect(close_old_connections)
        request_finished.connect(close_old_connections)
    return status[0]


def sent(events):
    sentry_sdk.flush()
    assert events, "no event was captured"
    return events[-1]


def as_text(event):
    """The event as JSON, minus source context: next to each stack frame Sentry
    sends the surrounding lines of *code*. Here that code is this test file,
    which contains the secrets as literals, so it would always "leak" them."""
    event = json.loads(json.dumps(event))
    for exception in (event.get("exception") or {}).get("values", []):
        for frame in (exception.get("stacktrace") or {}).get("frames", []):
            for key in ("pre_context", "context_line", "post_context"):
                frame.pop(key, None)
    return json.dumps(event)


# --- End to end -------------------------------------------------------------------

@pytest.mark.django_db
def test_failed_reset_email_reaches_sentry_without_the_address(sentry_events, customer, monkeypatch):
    def refuse(user):
        raise SMTPRecipientsRefused({EMAIL: (550, f"5.1.1 <{EMAIL}> unknown".encode())})
    monkeypatch.setattr("accounts.views.send_password_reset_email", refuse)

    status = wsgi_request(
        "POST", "/api/auth/password-reset/", {"email": EMAIL},
        cookie="access_token=secret-cookie", x_cart_token="secret-cart-token", user_agent="Mozilla/5.0",
    )

    assert status.startswith("200")         # the customer never sees the failure
    event = sent(sentry_events)
    text = as_text(event)
    assert EMAIL not in text
    assert "secret-cookie" not in text and "secret-cart-token" not in text
    assert "[email]" in text                                     # redacted, not just missing
    assert set(event["request"]) <= {"method", "url", "headers"}  # no body, no cookies
    assert event["request"]["headers"] == {"User-Agent": "Mozilla/5.0", "Content-Type": "application/json"}
    assert str(customer.pk) in text                              # the user id stays, for debugging


@pytest.mark.django_db
def test_crash_on_guest_order_page_hides_the_token(sentry_events, monkeypatch):
    def crash(self, request):
        raise RuntimeError(f"boom for {EMAIL}")
    monkeypatch.setattr("orders.views.GuestOrderView.get", crash)
    status = wsgi_request("GET", "/api/orders/guest/", x_order_token="SECRET-TOKEN-123", user_agent="Mozilla/5.0")

    assert status.startswith("500")
    event = sent(sentry_events)
    text = as_text(event)
    assert event["request"]["url"] == "http://testserver/api/orders/guest/"
    assert "SECRET-TOKEN-123" not in text                   # the header is not on the allowlist
    assert EMAIL not in text


# --- before_send and before_breadcrumb on their own -----------------------------------

def test_scrub_event_keeps_only_allowlisted_request_fields():
    event = {
        "request": {
            "method": "POST", "url": "https://api.shop.rs/api/orders/guest/abc/",
            "data": {"password": "x", "line1": "Knez Mihailova 1"},
            "cookies": {"refresh_token": "x"}, "query_string": "email=a@b.rs",
            "headers": {"User-Agent": "UA", "X-Cart-Token": "x", "X-Order-Token": "x", "Authorization": "Bearer x"},
        },
        "user": {"email": EMAIL},
        "logentry": {"message": "Failed for %s", "params": [EMAIL], "formatted": f"Failed for {EMAIL}"},
    }

    scrubbed = scrub_event(event, None)

    assert scrubbed["request"] == {
        "method": "POST", "url": "https://api.shop.rs/api/orders/guest/[token]/", "headers": {"User-Agent": "UA"},
    }
    assert "user" not in scrubbed
    assert scrubbed["logentry"] == {"message": "Failed for %s", "formatted": "Failed for [email]"}


def test_scrub_event_redacts_plain_messages_and_drops_extra():
    """capture_message("...") events carry a plain string, not a logentry."""
    event = {"message": f"Order mail to {EMAIL} bounced", "transaction": "/api/orders/guest/abc.def/",
             "extra": {"email": EMAIL}}

    scrubbed = scrub_event(event, None)

    assert scrubbed["message"] == "Order mail to [email] bounced"
    assert scrubbed["transaction"] == "/api/orders/guest/[token]/"
    assert "extra" not in scrubbed
    assert EMAIL not in json.dumps(scrubbed)


def test_scrub_event_drops_sql_breadcrumbs_already_in_the_event():
    """before_breadcrumb drops SQL when it's recorded; before_send must drop it too, not pass it on."""
    event = {"breadcrumbs": {"values": [
        # Never executed: a fake SQL breadcrumb the scrubber must drop.
        {"category": "query", "message": f"SELECT * FROM accounts_user WHERE email = '{EMAIL}'"},  # noqa: S608
        {"category": "accounts", "message": f"sent to {EMAIL}", "data": {"to": EMAIL}},
    ]}}

    scrubbed = scrub_event(event, None)

    assert scrubbed["breadcrumbs"]["values"] == [{"category": "accounts", "message": "sent to [email]"}]


def test_sql_breadcrumbs_are_dropped_and_others_redacted():
    assert scrub_breadcrumb({"category": "query", "message": "SELECT ... 'a@b.rs'"}, None) is None
    crumb = scrub_breadcrumb({"category": "accounts", "message": f"sent to {EMAIL}", "data": {"x": 1}}, None)
    assert crumb == {"category": "accounts", "message": "sent to [email]"}
