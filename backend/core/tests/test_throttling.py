"""
Throttling: who is counted, where the counts live, and the endpoints added in step 5.

Rates are in settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]. Visitors are
counted per IP, logged-in users per account. Tests normally use the in-memory
cache (see conftest.py); test_throttle_counts_live_in_the_database_cache uses
production's database cache.
"""
import pytest
from django.db import connection
from django.urls import reverse
from rest_framework.test import APIClient

from conftest import PASSWORD

pytestmark = pytest.mark.django_db

LOGIN = "/api/auth/login/"


def wrong_login(client, email="kupac@example.com", **extra):
    return client.post(LOGIN, {"email": email, "password": "wrong"}, **extra)


# --- Who is counted -------------------------------------------------------------

def test_fake_forwarded_for_does_not_escape_the_limit(customer):
    """A client can write anything into X-Forwarded-For. With NUM_PROXIES=0 it is
    ignored, so a new fake IP per request is still the same visitor."""
    client = APIClient()
    for n in range(10):
        assert wrong_login(client, HTTP_X_FORWARDED_FOR=f"10.0.0.{n}").status_code == 401

    assert wrong_login(client, HTTP_X_FORWARDED_FOR="10.0.0.99").status_code == 429


def test_behind_one_proxy_the_address_it_appended_counts(customer, settings):
    """With NUM_PROXIES=1 DRF takes the LAST address in X-Forwarded-For, the one our
    proxy appended. Whatever the client put in front of it doesn't matter."""
    settings.REST_FRAMEWORK = {**settings.REST_FRAMEWORK, "NUM_PROXIES": 1}
    client = APIClient()
    for n in range(10):
        response = wrong_login(client, HTTP_X_FORWARDED_FOR=f"6.6.6.{n}, 203.0.113.5")
        assert response.status_code == 401

    assert wrong_login(client, HTTP_X_FORWARDED_FOR="6.6.6.99, 203.0.113.5").status_code == 429
    # A different real client behind the same proxy has its own count. (Another email: kupac@
    # has used up its failed logins, a separate limit, see accounts/tests/test_login_limits.py.)
    assert wrong_login(client, "drugi@example.com", HTTP_X_FORWARDED_FOR="198.51.100.7").status_code == 401


# --- Where the counts live ---------------------------------------------------------

def test_throttle_counts_live_in_the_database_cache(customer, settings):
    """Production's cache: shared by all worker processes, survives restarts."""
    settings.CACHES = {"default": {"BACKEND": "django.core.cache.backends.db.DatabaseCache",
                                   "LOCATION": "django_cache"}}
    client = APIClient()
    for _ in range(10):
        wrong_login(client)

    assert wrong_login(client).status_code == 429
    with connection.cursor() as cursor:
        cursor.execute("SELECT cache_key FROM django_cache WHERE cache_key LIKE %s", ["%throttle_login%"])
        keys = [row[0] for row in cursor.fetchall()]
    # Two counts: attempts from this IP, and failed logins for this email (accounts/login_limits.py).
    assert len(keys) == 2 and sum("throttle_login_failures_" in key for key in keys) == 1


# --- Endpoints that had no limit ----------------------------------------------------

def test_google_login_shares_the_login_limit(customer, monkeypatch):
    monkeypatch.setattr(
        "accounts.serializers.id_token.verify_oauth2_token",
        lambda token, request, client_id: {"sub": "g-1", "email": "g@gmail.com", "email_verified": True},
    )
    client = APIClient()
    for _ in range(5):
        wrong_login(client)
    for _ in range(5):
        assert client.post("/api/auth/google/", {"credential": "fake"}).status_code == 200

    assert client.post("/api/auth/google/", {"credential": "fake"}).status_code == 429


def test_token_refresh_is_limited(db):
    client = APIClient()
    for _ in range(30):
        assert client.post("/api/auth/token/refresh/", {"refresh": "garbage"}).status_code == 401

    assert client.post("/api/auth/token/refresh/", {"refresh": "garbage"}).status_code == 429


def test_password_check_on_account_deletion_is_limited(client_for, customer):
    client = client_for(customer)
    for _ in range(3):
        assert client.delete("/api/auth/me/", {"password": "guess"}).status_code == 400

    assert client.delete("/api/auth/me/", {"password": PASSWORD}).status_code == 429
    assert client.get("/api/auth/me/").status_code == 200       # reading the profile isn't limited


def test_password_reset_is_limited_per_target_email_across_ips(customer):
    client = APIClient()
    for n in range(3):
        response = client.post("/api/auth/password-reset/", {"email": "KUPAC@example.com"}, REMOTE_ADDR=f"192.0.2.{n}")
        assert response.status_code == 200

    # A fourth IP doesn't help; the address is the same (case doesn't matter).
    blocked = client.post("/api/auth/password-reset/", {"email": "kupac@example.com"}, REMOTE_ADDR="192.0.2.50")
    assert blocked.status_code == 429
    # Another address from that IP is fine.
    other = client.post("/api/auth/password-reset/", {"email": "drugi@example.com"}, REMOTE_ADDR="192.0.2.50")
    assert other.status_code == 200


def test_password_reset_limit_reveals_nothing_about_accounts(db):
    """Unknown addresses are counted exactly like registered ones."""
    client = APIClient()
    for n in range(3):
        client.post("/api/auth/password-reset/", {"email": "nepostoji@example.com"}, REMOTE_ADDR=f"192.0.2.{n}")

    response = client.post("/api/auth/password-reset/", {"email": "nepostoji@example.com"}, REMOTE_ADDR="192.0.2.9")
    assert response.status_code == 429


# --- Django admin login ---------------------------------------------------------

def test_admin_login_is_limited_even_with_the_right_password(client, superuser):
    url = reverse("admin:login")
    for _ in range(10):
        client.post(url, {"username": superuser.email, "password": "wrong"})

    response = client.post(url, {"username": superuser.email, "password": PASSWORD})

    assert response.status_code == 200      # the login page again
    assert "Too many login attempts" in str(response.context["form"].non_field_errors())
    assert "_auth_user_id" not in client.session
