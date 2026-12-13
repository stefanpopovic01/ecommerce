"""
Cookie authentication and CSRF (step 1a).

APIClient skips CSRF checks unless created with enforce_csrf_checks=True, so every
test here that cares about CSRF uses that. Without it these tests would pass even
if the CSRF check were missing.
"""
import pytest
from django.http import HttpResponse
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.cookies import clear_auth_cookies, set_auth_cookies

ME = "/api/auth/me/"
CSRF = "/api/auth/csrf/"


@pytest.fixture
def browser():
    """A client that behaves like a browser: it keeps cookies and Django checks CSRF."""
    return APIClient(enforce_csrf_checks=True)


def log_in_with_cookie(client, user):
    client.cookies["access_token"] = str(RefreshToken.for_user(user).access_token)


def get_csrf_token(client):
    response = client.get(CSRF)
    assert response.status_code == 200
    return response.data["csrf_token"]


# --- The CSRF endpoint ----------------------------------------------------

def test_csrf_endpoint_sets_cookie_and_returns_token(browser, db):
    response = browser.get(CSRF)

    assert response.status_code == 200
    assert response.data["csrf_token"]
    cookie = response.cookies["csrftoken"]
    assert not cookie["httponly"]       # readable by design; the secret part is that other sites can't read it
    assert cookie["samesite"] == "Lax"


def test_csrf_endpoint_works_with_broken_login_cookie(browser, db):
    browser.cookies["access_token"] = "expired.or.broken"
    assert browser.get(CSRF).status_code == 200


# --- Reading the access token from the cookie -----------------------------

def test_cookie_authenticates_get(browser, customer):
    log_in_with_cookie(browser, customer)

    response = browser.get(ME)

    assert response.status_code == 200
    assert response.data["email"] == customer.email


def test_broken_cookie_gives_401_so_frontend_refreshes(browser, db):
    browser.cookies["access_token"] = "expired.or.broken"

    response = browser.get(ME)

    assert response.status_code == 401
    assert response["WWW-Authenticate"].startswith("Bearer")


def test_no_cookie_no_header_is_anonymous(browser, db):
    assert browser.get(ME).status_code == 401


# --- CSRF on unsafe methods -------------------------------------------------

def test_cookie_post_without_csrf_token_is_refused(browser, customer):
    log_in_with_cookie(browser, customer)

    response = browser.patch(ME, {"first_name": "Napadač"}, format="json")

    assert response.status_code == 403
    assert "CSRF" in response.data["detail"]
    customer.refresh_from_db()
    assert customer.first_name == "Marko"


def test_cookie_post_with_wrong_csrf_token_is_refused(browser, customer):
    log_in_with_cookie(browser, customer)
    get_csrf_token(browser)

    response = browser.patch(ME, {"first_name": "Napadač"}, format="json", HTTP_X_CSRFTOKEN="x" * 64)

    assert response.status_code == 403


def test_cookie_post_with_csrf_token_works(browser, customer):
    log_in_with_cookie(browser, customer)
    token = get_csrf_token(browser)

    response = browser.patch(ME, {"first_name": "Janko"}, format="json", HTTP_X_CSRFTOKEN=token)

    assert response.status_code == 200
    customer.refresh_from_db()
    assert customer.first_name == "Janko"


def test_cookie_post_from_untrusted_origin_is_refused(browser, customer):
    """Even with a valid token: the Origin header must be our own host or a trusted origin."""
    log_in_with_cookie(browser, customer)
    token = get_csrf_token(browser)

    response = browser.patch(
        ME, {"first_name": "Napadač"}, format="json",
        HTTP_X_CSRFTOKEN=token, HTTP_ORIGIN="https://evil.example",
    )

    assert response.status_code == 403
    assert "Origin" in response.data["detail"]


def test_cookie_post_from_trusted_origin_works(browser, customer, settings):
    settings.CSRF_TRUSTED_ORIGINS = ["https://www.shop.rs"]
    log_in_with_cookie(browser, customer)
    token = get_csrf_token(browser)

    response = browser.patch(
        ME, {"first_name": "Janko"}, format="json",
        HTTP_X_CSRFTOKEN=token, HTTP_ORIGIN="https://www.shop.rs",
    )

    assert response.status_code == 200


# --- The Authorization header keeps working, without CSRF -------------------

def test_bearer_header_needs_no_csrf(browser, customer):
    browser.credentials(HTTP_AUTHORIZATION=f"Bearer {RefreshToken.for_user(customer).access_token}")

    response = browser.patch(ME, {"first_name": "Janko"}, format="json")

    assert response.status_code == 200


def test_header_wins_over_cookie(browser, customer, make_user):
    other = make_user(email="drugi@example.com")
    log_in_with_cookie(browser, other)
    browser.credentials(HTTP_AUTHORIZATION=f"Bearer {RefreshToken.for_user(customer).access_token}")

    assert browser.get(ME).data["email"] == customer.email


# --- Cookie helpers ---------------------------------------------------------

def test_set_auth_cookies_attributes(settings):
    # The production values, set explicitly so a developer's .env can't change this test.
    settings.COOKIE_SECURE = True
    settings.COOKIE_DOMAIN = None

    response = set_auth_cookies(HttpResponse(), "ACCESS", "REFRESH")

    access = response.cookies["access_token"]
    assert access.value == "ACCESS"
    assert access["path"] == "/api/"
    assert access["max-age"] == 10 * 60
    assert access["httponly"] and access["secure"]
    assert access["samesite"] == "Lax"
    assert access["domain"] == ""       # host-only unless COOKIE_DOMAIN is set

    refresh = response.cookies["refresh_token"]
    assert refresh.value == "REFRESH"
    assert refresh["path"] == "/api/auth/token/"
    assert refresh["max-age"] == 14 * 24 * 60 * 60
    assert refresh["httponly"] and refresh["secure"]


def test_set_auth_cookies_follows_settings(settings):
    settings.COOKIE_SECURE = False
    settings.COOKIE_DOMAIN = ".shop.rs"

    access = set_auth_cookies(HttpResponse(), "ACCESS").cookies["access_token"]

    assert not access["secure"]
    assert access["domain"] == ".shop.rs"


def test_set_auth_cookies_without_refresh_sets_only_access():
    response = set_auth_cookies(HttpResponse(), "ACCESS")
    assert "refresh_token" not in response.cookies


def test_clear_auth_cookies_expires_both_on_their_paths():
    response = clear_auth_cookies(HttpResponse())

    for name, path in (("access_token", "/api/"), ("refresh_token", "/api/auth/token/")):
        cookie = response.cookies[name]
        assert cookie.value == ""
        assert cookie["max-age"] == 0
        assert cookie["path"] == path   # a delete only works on the path the cookie was set on
