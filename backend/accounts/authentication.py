"""
JWT authentication from either the Authorization header or the access token cookie.

Why CSRF is checked only for the cookie:
A browser attaches cookies to every request to our API on its own, including
requests started by another site's page. That is what CSRF abuses. The
Authorization header is different: a browser never adds it by itself, only
code that already holds the token can, so a forged request can't carry it.

Why this class has to do the check itself:
Django's CsrfViewMiddleware is in MIDDLEWARE, but DRF marks every APIView as
csrf_exempt and leaves the check to the authentication class. DRF's own
SessionAuthentication does the same thing we do here (see enforce_csrf there).
"""
from django.conf import settings
from drf_spectacular.contrib.rest_framework_simplejwt import SimpleJWTScheme
from rest_framework import exceptions
from rest_framework.authentication import CSRFCheck
from rest_framework_simplejwt.authentication import JWTAuthentication


def enforce_csrf(request):
    """Run Django's CSRF checks on this request; raise 403 if they fail.

    For unsafe methods (POST, PUT, PATCH, DELETE) this checks the Origin header
    against the host and CSRF_TRUSTED_ORIGINS, and the X-CSRFToken header
    against the csrftoken cookie. Safe methods (GET, HEAD, OPTIONS) pass.
    """
    check = CSRFCheck(lambda req: None)
    check.process_request(request)  # reads the csrftoken cookie into request.META
    reason = check.process_view(request, None, (), {})
    if reason:
        raise exceptions.PermissionDenied(f"CSRF Failed: {reason}")


class CookieJWTAuthentication(JWTAuthentication):
    def authenticate(self, request):
        # 1. Authorization header present: plain simplejwt, no CSRF needed.
        if self.get_header(request) is not None:
            return super().authenticate(request)

        # 2. Access token cookie.
        raw_token = request.COOKIES.get(settings.AUTH_COOKIE_ACCESS)
        if not raw_token:
            return None  # anonymous; permission classes decide what happens next

        # An expired or broken token gives 401, so the frontend knows to refresh.
        validated_token = self.get_validated_token(raw_token.encode())
        # Valid token but a forged request gives 403. Checked before the user
        # lookup, so a rejected request costs no database query.
        enforce_csrf(request)
        return self.get_user(validated_token), validated_token


class CookieJWTScheme(SimpleJWTScheme):
    """Tells drf-spectacular (API docs) that our class is a JWT bearer scheme like simplejwt's."""
    target_class = "accounts.authentication.CookieJWTAuthentication"
