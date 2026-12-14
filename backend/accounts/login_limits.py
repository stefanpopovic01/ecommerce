"""
Failed logins per account (email address), next to the per-IP login limit.

The per-IP limit ("login") stops one machine from guessing. Someone with many IPs
gets a fresh allowance on each, so this also counts failed logins per email,
whatever IP they come from. Only failures count: a customer who logs in every day
never gets near it. Once the limit is reached, that email is refused (429) before
the password is checked, so further guesses test nothing, the right password
included.

Not a DRF throttle class: a throttle counts every request before the view runs,
and here only the outcome (a failure) may count. The API login view and the Django
admin login form both use it, so an attacker can't split the guesses between them.

Counted the same whether or not an account exists, so a 429 reveals nothing about
which emails are registered. The cache key holds a hash of the email, not the
email. Like DRF's throttles, the count is a read followed by a write, so two
failures at the same instant can count as one: the limit is approximate, which
doesn't matter for guessing.

The rate is in settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["login_failures"].
"""
import hashlib
import logging
import time

from django.core.cache import cache
from rest_framework.settings import api_settings

logger = logging.getLogger(__name__)

SCOPE = "login_failures"
PERIODS = {"s": 1, "m": 60, "h": 3600, "d": 86400}


def _now():
    return time.time()


def _rate():
    """(failures allowed, window in seconds), e.g. "10/hour" -> (10, 3600). Read on every call,
    not once at import, so a changed setting (in tests too) takes effect."""
    count, period = api_settings.DEFAULT_THROTTLE_RATES[SCOPE].split("/")
    return int(count), PERIODS[period[0]]


def _digest(email):
    return hashlib.sha256(email.strip().lower().encode()).hexdigest()


def _key(email):
    if not isinstance(email, str) or not email.strip():
        return None  # nothing to count; the login is refused as invalid anyway
    return f"throttle_{SCOPE}_{_digest(email)}"


def _recent_failures(key, window):
    """The failure times still inside the window (a sliding window, as DRF's throttles use)."""
    cutoff = _now() - window
    return [moment for moment in cache.get(key, []) if moment > cutoff]


def is_blocked(email):
    """True if this email has reached the limit of failed logins. Check before the password."""
    key = _key(email)
    if key is None:
        return False
    allowed, window = _rate()
    return len(_recent_failures(key, window)) >= allowed


def record_failure(email):
    """Count one failed login for this email (wrong password, unknown email, inactive account)."""
    key = _key(email)
    if key is None:
        return
    allowed, window = _rate()
    failures = _recent_failures(key, window)
    failures.append(_now())
    cache.set(key, failures, window)
    if len(failures) == allowed:
        # Logged once, when the limit is reached. A hash prefix, never the address: logs reach Sentry.
        logger.warning("Failed-login limit reached for an account (key %s)", _digest(email)[:12])


def clear(email):
    """Forget the failures, after a successful password reset: the way back in for a customer
    someone locked out on purpose."""
    key = _key(email)
    if key is not None:
        cache.delete(key)
