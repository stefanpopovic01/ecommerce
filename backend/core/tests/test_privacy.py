"""redact() and the logging filter: personal data never reaches a log line."""
import io
import logging
from smtplib import SMTPRecipientsRefused

import pytest

from core.privacy import RedactingFilter, redact


@pytest.mark.parametrize("text, expected", [
    ("Failed for kupac@example.com", "Failed for [email]"),
    ("ana.anic+shop@mail.co.rs refused", "[email] refused"),
    ("call +381601234567", "call [phone]"),
    ("call 060 123 4567 or 060/123-4567", "call [phone] or [phone]"),
    ("GET /api/orders/guest/abc.def:123/ 500", "GET /api/orders/guest/[token]/ 500"),
    ("link https://www.shop.rs/porudzbina#abc.def:123 failed", "link https://www.shop.rs/porudzbina#[token] failed"),
    ("reset https://www.shop.rs/nalog/nova-lozinka#uid=MTIz&token=cx2-9f8e7d sent",
     "reset https://www.shop.rs/nalog/nova-lozinka#uid=[uid]&token=[token] sent"),
    ("GET /reset-password?uid=MTIz&token=cx2-9f8e7d 200", "GET /reset-password?uid=[uid]&token=[token] 200"),
    ("token eyJhbGciOiJIUzI1NiJ9.eyJ1c2VyIjoxfQ.sig-nature_x", "token [jwt]"),
])
def test_redact_replaces_personal_data(text, expected):
    assert redact(text) == expected


@pytest.mark.parametrize("text", [
    "Order SR-7K4M9Q confirmed",
    "Total 4430.00 RSD",
    "User 3f2b8c1e-9a7d-4e21-b6c3-0123456789ab",   # ids stay: needed for debugging
    "Variant HAL-XL stock 12",
])
def test_redact_keeps_what_debugging_needs(text):
    assert redact(text) == text


def test_redact_leaves_non_strings_alone():
    assert redact(None) is None
    assert redact(42) == 42


def test_logging_filter_redacts_message_args_and_traceback():
    """The realistic case: the mail server refuses an address, and the address is
    in the exception text, which ends up in the traceback."""
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(logging.Formatter("%(levelname)s %(message)s"))
    handler.addFilter(RedactingFilter())
    logger = logging.getLogger("test.privacy")
    logger.addHandler(handler)
    logger.propagate = False
    try:
        try:
            raise SMTPRecipientsRefused({"kupac@example.com": (550, b"5.1.1 <kupac@example.com> unknown")})
        except SMTPRecipientsRefused:
            logger.exception("Email to %s failed", "kupac@example.com")
    finally:
        logger.removeHandler(handler)

    output = stream.getvalue()
    assert "kupac@example.com" not in output
    assert "Email to [email] failed" in output
    assert "SMTPRecipientsRefused" in output        # the traceback itself is kept


def test_settings_put_the_filter_on_the_log_handler():
    root_filters = [f for h in logging.getLogger().handlers for f in h.filters]
    assert any(isinstance(f, RedactingFilter) for f in root_filters)
