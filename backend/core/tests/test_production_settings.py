"""
Production settings: the environment decides, and the defaults are the safe ones.

settings.py runs once, when it is imported, so a test can't just change an env
variable and look again. Each test starts a fresh Python process with the
environment it wants. Variables passed here win over .env (django-environ only
fills in what isn't set), the rest (database etc.) still comes from .env.
"""
import json
import os
import secrets
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[2]

PRODUCTION = {
    "DEBUG": "False",
    "SECRET_KEY": secrets.token_urlsafe(50),
    "ALLOWED_HOSTS": "api.shop.rs",
    "COOKIE_SECURE": "True",
    "ADMIN_URL": "tajno-7k3m/",
    "FRONTEND_ORIGINS": "https://www.shop.rs",
}

DEVELOPMENT = {"DEBUG": "True", "COOKIE_SECURE": "False", "ADMIN_URL": "admin/"}

SHOW_SETTINGS = """
import json, django
from django.conf import settings
django.setup()
print(json.dumps({
    "SECURE_SSL_REDIRECT": settings.SECURE_SSL_REDIRECT,
    "SECURE_HSTS_SECONDS": settings.SECURE_HSTS_SECONDS,
    "SECURE_HSTS_INCLUDE_SUBDOMAINS": settings.SECURE_HSTS_INCLUDE_SUBDOMAINS,
    "SECURE_PROXY_SSL_HEADER": settings.SECURE_PROXY_SSL_HEADER,
    "SESSION_COOKIE_SECURE": settings.SESSION_COOKIE_SECURE,
    "CSRF_COOKIE_SECURE": settings.CSRF_COOKIE_SECURE,
    "RENDERERS": settings.REST_FRAMEWORK.get("DEFAULT_RENDERER_CLASSES"),
    "NUM_PROXIES": settings.REST_FRAMEWORK["NUM_PROXIES"],
    "CACHE_BACKEND": settings.CACHES["default"]["BACKEND"],
}))
"""


def run(args, **env_overrides):
    env = {**os.environ, "DJANGO_SETTINGS_MODULE": "core.settings", **env_overrides}
    return subprocess.run([sys.executable, *args], cwd=BACKEND, env=env, capture_output=True, text=True)


def settings_under(**env_overrides):
    result = run(["-c", SHOW_SETTINGS], **env_overrides)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout.strip().splitlines()[-1])


def deploy_check_ids(**env_overrides):
    """The ids of the warnings `check --deploy` reports, e.g. {"security.W018"}."""
    output = run(["manage.py", "check", "--deploy"], **env_overrides)
    text = output.stdout + output.stderr
    return {line.split("(")[1].split(")")[0] for line in text.splitlines() if line.startswith("?: (")}


# --- check --deploy -----------------------------------------------------------

def test_deploy_check_is_clean_with_production_values():
    ids = deploy_check_ids(**PRODUCTION)
    # Only the known drf-spectacular naming warning is left (a bug-review item, not security).
    assert ids <= {"drf_spectacular.W001"}, ids


def test_deploy_check_catches_development_values():
    ids = deploy_check_ids(**DEVELOPMENT)

    for expected in ("security.W018", "security.W008", "security.W004", "security.W012", "accounts.W001"):
        assert expected in ids


# --- What the environment turns on and off -------------------------------------

def test_production_values_are_strict():
    s = settings_under(**PRODUCTION)

    assert s["SECURE_SSL_REDIRECT"] is True
    assert s["SECURE_HSTS_SECONDS"] == 3600           # 1 hour at first; raise after launch
    assert s["SECURE_HSTS_INCLUDE_SUBDOMAINS"] is True
    assert s["SECURE_PROXY_SSL_HEADER"] is None       # forwarded headers are not trusted by default
    assert s["SESSION_COOKIE_SECURE"] is True
    assert s["CSRF_COOKIE_SECURE"] is True
    assert s["RENDERERS"] == ["rest_framework.renderers.JSONRenderer"]
    assert s["NUM_PROXIES"] == 0                      # X-Forwarded-For ignored unless configured
    assert s["CACHE_BACKEND"] == "django.core.cache.backends.db.DatabaseCache"   # shared by all workers


def test_development_values_are_relaxed():
    s = settings_under(**DEVELOPMENT)

    assert s["SECURE_SSL_REDIRECT"] is False
    assert s["SECURE_HSTS_SECONDS"] == 0
    assert s["RENDERERS"] is None                     # DRF default, includes the browsable API


def test_proxy_header_only_trusted_when_asked():
    s = settings_under(**PRODUCTION, BEHIND_HTTPS_PROXY="True")

    assert s["SECURE_PROXY_SSL_HEADER"] == ["HTTP_X_FORWARDED_PROTO", "https"]


def test_hsts_can_be_raised_after_launch():
    assert settings_under(**PRODUCTION, SECURE_HSTS_SECONDS="31536000")["SECURE_HSTS_SECONDS"] == 31536000


# --- Startup refuses a missing key ----------------------------------------------

def test_missing_secret_key_stops_startup():
    result = run(["manage.py", "check"], **{**PRODUCTION, "SECRET_KEY": ""})

    assert result.returncode != 0
    assert "SECRET_KEY is not set" in result.stderr
