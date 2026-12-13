"""
Throttles that DRF's ScopedRateThrottle can't express. Rates are in
settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] like all the others.
"""
import hashlib

from rest_framework.throttling import SimpleRateThrottle


class PasswordResetEmailThrottle(SimpleRateThrottle):
    """Limit reset emails per *target address*, next to the per-IP limit.

    The per-IP limit alone lets someone with many IPs flood one person's inbox
    (and hurt the shop's email reputation). Counted whether or not an account
    exists, so a 429 reveals nothing about which emails are registered. The
    cache key holds a hash of the address, not the address itself.
    """
    scope = "password_reset_email"

    def get_cache_key(self, request, view):
        email = request.data.get("email") if isinstance(request.data, dict) else None
        if not isinstance(email, str) or not email.strip():
            return None  # nothing to count; the serializer rejects the request anyway
        digest = hashlib.sha256(email.strip().lower().encode()).hexdigest()
        return self.cache_format % {"scope": self.scope, "ident": digest}


class AdminLoginThrottle(SimpleRateThrottle):
    """Attempts at the Django admin login form, per IP (used in SuperuserAdminLoginForm).

    The admin is plain Django, so DRF's throttles never run there. Reusing a DRF
    throttle class gives it the same cache and the same client IP logic
    (NUM_PROXIES) as the API. Every attempt counts, successful ones too.
    """
    scope = "admin_login"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}
