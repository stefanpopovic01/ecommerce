"""
Production settings: the environment decides, and the defaults are the safe ones.

settings.py runs once, when it is imported, so a test can't just change an env
variable and look again. Each test starts a fresh Python process with the
environment it wants. Variables passed here win over .env (django-environ only
fills in what isn't set), the rest (database etc.) still comes from .env.
Everything the tests rely on is set here: they must pass with a .env copied
from .env.example plus a real DATABASE_URL.
"""
import json
import os
import re
import secrets
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[2]

PRODUCTION = {
    "DEBUG": "False",
    "SECRET_KEY": secrets.token_urlsafe(50),
    "ALLOWED_HOSTS": "api.shop.rs",
    "COOKIE_SECURE": "True",
    "ADMIN_URL": "tajno-7k3m/",
    "FRONTEND_ORIGINS": "https://www.shop.rs",
    "FRONTEND_URL": "https://www.shop.rs",
    "DASHBOARD_URL": "https://admin.shop.rs",
    "EMAIL_BACKEND": "smtp",
    # Dummy SMTP values, so these tests don't depend on a developer's .env.
    # Nothing here sends mail.
    "EMAIL_HOST": "smtp.example.com",
    "EMAIL_HOST_USER": "shop",
    "EMAIL_HOST_PASSWORD": "not-a-real-password",
    # A DSN that goes nowhere (port 9 on this machine): checks never send anything,
    # and if something did, it couldn't leave the machine.
    "SENTRY_DSN": "http://public@127.0.0.1:9/1",
}

DEVELOPMENT = {
    "DEBUG": "True",
    "COOKIE_SECURE": "False",
    "ADMIN_URL": "admin/",
    "FRONTEND_URL": "http://localhost:3000",
    "DASHBOARD_URL": "http://localhost:3000",
    "SENTRY_DSN": "",
}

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
    # This Python, with arguments written in the test: no outside input reaches the command.
    return subprocess.run([sys.executable, *args], cwd=BACKEND, env=env, capture_output=True, text=True)  # noqa: S603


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
    # Nothing at all: drf-spectacular builds the API schema during check, so this also
    # catches schema warnings (two serializers with the same name, an unknown field type).
    assert ids == set(), ids


def test_deploy_check_catches_development_values():
    ids = deploy_check_ids(**DEVELOPMENT)

    for expected in (
        "security.W018", "security.W008", "security.W004", "security.W012", "accounts.W001",
        "core.W002", "core.W003", "core.W004",
    ):
        assert expected in ids


def test_deploy_check_catches_missing_frontend_origins():
    assert "core.W001" in deploy_check_ids(**{**PRODUCTION, "FRONTEND_ORIGINS": ""})


def test_deploy_check_catches_plain_http_email_links():
    assert "core.W002" in deploy_check_ids(**{**PRODUCTION, "FRONTEND_URL": "http://www.shop.rs"})
    assert "core.W002" in deploy_check_ids(**{**PRODUCTION, "DASHBOARD_URL": "https://localhost"})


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


# --- Startup refuses missing required values -------------------------------------

REQUIRED = [
    "SECRET_KEY", "DATABASE_URL", "CLOUDINARY_URL", "GOOGLE_CLIENT_ID", "DEFAULT_FROM_EMAIL",
    "FRONTEND_URL", "DASHBOARD_URL", "EMAIL_HOST", "EMAIL_HOST_USER", "EMAIL_HOST_PASSWORD",
]


@pytest.mark.parametrize("name", REQUIRED)
def test_missing_required_value_stops_startup(name):
    # An empty value counts as missing; it also keeps .env from filling it in.
    result = run(["manage.py", "check"], **{**PRODUCTION, name: ""})

    # Not just a message: "check" must fail, which it didn't with
    # django-environ's own error (manage.py swallowed it and said "no issues").
    assert result.returncode != 0
    assert f"{name} is not set" in result.stderr


CLOUDINARY_FROM_DOTENV = """
import json, os
# What happens when CLOUDINARY_URL comes from .env: `import cloudinary` runs before
# settings read the file, so the variable isn't in the environment yet at import.
os.environ.pop("CLOUDINARY_URL", None)
settings_module = os.environ.pop("DJANGO_SETTINGS_MODULE")  # cloudinary reads settings at import
import cloudinary
os.environ["CLOUDINARY_URL"] = "cloudinary://test-key:test-secret@test-cloud"
os.environ["DJANGO_SETTINGS_MODULE"] = settings_module
import django
django.setup()
c = cloudinary.config()
print(json.dumps([c.cloud_name, c.api_key, c.api_secret, c.secure]))
"""


def test_cloudinary_reads_its_url_even_when_imported_first():
    """Without this, image URLs had no cloud name and upload signatures no secret."""
    result = run(["-c", CLOUDINARY_FROM_DOTENV])

    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout.strip().splitlines()[-1]) == ["test-cloud", "test-key", "test-secret", True]


def test_console_email_needs_no_smtp_server():
    no_smtp = {"EMAIL_BACKEND": "console", "EMAIL_HOST": "", "EMAIL_HOST_USER": "", "EMAIL_HOST_PASSWORD": ""}
    result = run(["manage.py", "check"], **{**PRODUCTION, **no_smtp})

    assert result.returncode == 0, result.stderr


# --- .env.example stays complete -----------------------------------------------------

def test_env_example_lists_every_variable_settings_reads():
    settings_source = (BACKEND / "core" / "settings.py").read_text()
    read_by_settings = set(re.findall(r'(?:env(?:\.\w+)?|required)\(\s*"([A-Z_]+)"', settings_source))
    example = (BACKEND / ".env.example").read_text()
    documented = set(re.findall(r"^#? ?([A-Z_]+)=", example, flags=re.MULTILINE))

    assert read_by_settings, "the pattern found nothing: settings.py changed shape"
    assert read_by_settings - documented == set()
