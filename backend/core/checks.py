"""
Deploy checks for our own settings, shown by `python manage.py check --deploy`.

Django's deploy checks already cover DEBUG, ALLOWED_HOSTS, the secret key and
HSTS. These cover the settings only this project has: each one is a value that
works fine in development and quietly breaks (or weakens) a production server.
"""
from urllib.parse import urlsplit

from django.conf import settings
from django.core.checks import Tags, Warning, register


@register(Tags.security, deploy=True)
def check_frontend_origins(app_configs, **kwargs):
    if not settings.FRONTEND_ORIGINS:
        return [
            Warning(
                "FRONTEND_ORIGINS is empty: CORS and CSRF will refuse the storefront and dashboard.",
                hint="Set FRONTEND_ORIGINS=https://www.shop.rs,https://admin.shop.rs (exact origins, comma separated).",
                id="core.W001",
            )
        ]
    return []


@register(Tags.security, deploy=True)
def check_email_link_urls(app_configs, **kwargs):
    """Email links carry password reset and guest order tokens: https only."""
    problems = []
    for name in ("FRONTEND_URL", "DASHBOARD_URL"):
        url = getattr(settings, name)
        parts = urlsplit(url)
        if parts.scheme != "https" or parts.hostname in ("localhost", "127.0.0.1"):
            problems.append(
                Warning(
                    f"{name} is {url!r}: links in emails would use plain http or point to localhost.",
                    hint=f"Set {name} to the public https address, e.g. https://www.shop.rs.",
                    id="core.W002",
                )
            )
    return problems


@register(Tags.security, deploy=True)
def check_cookie_secure(app_configs, **kwargs):
    if not settings.COOKIE_SECURE:
        return [
            Warning(
                "COOKIE_SECURE is False: login and CSRF cookies would also be sent over plain http.",
                hint="Remove COOKIE_SECURE from the server's environment (the default is True).",
                id="core.W003",
            )
        ]
    return []


@register(deploy=True)
def check_error_monitoring(app_configs, **kwargs):
    if not settings.SENTRY_DSN:
        return [
            Warning(
                "SENTRY_DSN is not set: errors in production will only be in the server logs.",
                hint="Set SENTRY_DSN (Sentry, EU region, or a self-hosted GlitchTip). Ignore if that's a deliberate choice.",
                id="core.W004",
            )
        ]
    return []
