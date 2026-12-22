"""
Keeping personal data out of logs and error reports.

redact() is the one place that knows what personal data looks like in free
text. The logging filter below and Sentry's before_send (core/monitoring.py)
both use it, so logs and error reports are scrubbed the same way.

What stays on purpose: user and order ids (UUIDs), order numbers (SR-7K4M9Q),
amounts. They identify a record for debugging without saying who the person is.
"""
import logging
import re
import traceback

_PATTERNS = [
    # A guest order link's token is permanent access to that order. The email link has it
    # after # (/porudzbina#<token>, orders/emails.py); an older API form had it in the path
    # (/api/orders/guest/<token>).
    (re.compile(r"(/porudzbina#|/orders/guest/)[^/\s?#'\"]+"), r"\1[token]"),
    # Account email links (password reset, email verification, account deletion, staff
    # invite): uid and token, after # or in an older link's query. Valid ones open the account.
    (re.compile(r"\buid=[^&\s'\"]+&token=[^&\s'\"#]+"), "uid=[uid]&token=[token]"),
    (re.compile(r"eyJ[\w-]+\.[\w-]+\.[\w-]+"), "[jwt]"),
    (re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"), "[email]"),
    # International (+381601234567) and Serbian local (060 123 4567, 060/123-4567).
    (re.compile(r"(?<![\w+])(?:\+\d{8,15}|0\d{2}[ /-]?\d{3}[ /-]?\d{3,4})(?!\w)"), "[phone]"),
]


def redact(text):
    """Replace emails, phone numbers, JWTs and guest order tokens in a string."""
    if not isinstance(text, str):
        return text
    for pattern, replacement in _PATTERNS:
        text = pattern.sub(replacement, text)
    return text


class RedactingFilter(logging.Filter):
    """Logging filter: redacts the message and the traceback before any handler writes them.

    The traceback matters: an SMTP error's text contains the recipient's address.
    The record is changed in place, so the message is formatted here once.
    """

    def filter(self, record):
        record.msg = redact(record.getMessage())
        record.args = None
        if record.exc_info:
            record.exc_text = redact("".join(traceback.format_exception(*record.exc_info)).rstrip("\n"))
        return True
