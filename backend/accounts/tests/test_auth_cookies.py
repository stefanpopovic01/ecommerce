"""
Cookie authentication and CSRF.

APIClient skips CSRF checks unless created with enforce_csrf_checks=True, so every
test here that cares about CSRF uses that. Without it these tests would pass even
if the CSRF check were missing.
"""
import pytest
from django.http import HttpResponse
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.cookies import clear_auth_cookies, set_auth_cookies
from accounts.models import User
from accounts.tests.helpers import refresh_works
from conftest import PASSWORD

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


# ===========================================================================
# Step 1b: the views that set and clear the cookies
# ===========================================================================

LOGIN = "/api/auth/login/"
REFRESH = "/api/auth/token/refresh/"
LOGOUT = "/api/auth/token/logout/"


def browser_login(client, user):
    """Log in the way the frontend will: fetch a CSRF token, then POST the login with it.
    Returns the CSRF token for the following unsafe requests."""
    csrf = get_csrf_token(client)
    response = client.post(LOGIN, {"email": user.email, "password": PASSWORD}, format="json", HTTP_X_CSRFTOKEN=csrf)
    assert response.status_code == 200
    return csrf


def is_cleared(response, name):
    """True if the response tells the browser to delete this cookie."""
    return name in response.cookies and response.cookies[name]["max-age"] == 0


# --- Login ------------------------------------------------------------------

def test_login_without_csrf_token_is_refused(browser, customer):
    """Login CSRF: another site must not be able to log this browser into some account."""
    response = browser.post(LOGIN, {"email": customer.email, "password": PASSWORD}, format="json")

    assert response.status_code == 403
    assert "access_token" not in response.cookies


def test_login_with_csrf_token_sets_cookies(browser, customer):
    csrf = get_csrf_token(browser)

    response = browser.post(LOGIN, {"email": customer.email, "password": PASSWORD}, format="json", HTTP_X_CSRFTOKEN=csrf)

    assert response.status_code == 200
    assert set(response.data) == {"user"}
    assert response.cookies["access_token"]["httponly"]
    assert response.cookies["refresh_token"]["path"] == "/api/auth/token/"


def test_google_login_without_csrf_token_is_refused(browser, db, monkeypatch):
    monkeypatch.setattr(
        "accounts.serializers.id_token.verify_oauth2_token",
        lambda token, request, client_id: {"sub": "g-1", "email": "g@gmail.com", "email_verified": True},
    )

    refused = browser.post("/api/auth/google/", {"credential": "fake"}, format="json")
    assert refused.status_code == 403

    csrf = get_csrf_token(browser)
    allowed = browser.post("/api/auth/google/", {"credential": "fake"}, format="json", HTTP_X_CSRFTOKEN=csrf)
    assert allowed.status_code == 200
    assert allowed.cookies["access_token"].value


# --- Register ---------------------------------------------------------------

REGISTER = "/api/auth/register/"
NEW_CUSTOMER = {"first_name": "Ana", "last_name": "Anić", "email": "ana@example.com", "password": PASSWORD}


def test_register_without_csrf_token_is_refused(browser, db):
    """Register sets login cookies, so it needs the same login-CSRF defence as login."""
    response = browser.post(REGISTER, NEW_CUSTOMER, format="json")

    assert response.status_code == 403
    assert "access_token" not in response.cookies
    assert not User.objects.filter(email="ana@example.com").exists()


def test_register_logs_the_customer_in(browser, db, mailoutbox, django_capture_on_commit_callbacks):
    csrf = get_csrf_token(browser)

    with django_capture_on_commit_callbacks(execute=True):
        response = browser.post(REGISTER, NEW_CUSTOMER, format="json", HTTP_X_CSRFTOKEN=csrf)

    assert response.status_code == 201
    assert set(response.data) == {"user"}
    assert response.data["user"]["email"] == "ana@example.com"
    assert response.data["user"]["email_verified_at"] is None
    assert response.cookies["access_token"]["httponly"]
    assert response.cookies["refresh_token"]["path"] == "/api/auth/token/"
    assert len(mailoutbox) == 1  # the verification email still goes out

    # The cookies are a real login: /me works and the refresh token rotates.
    me = browser.get(ME)
    assert me.status_code == 200
    assert me.data["email"] == "ana@example.com"
    assert browser.post(REFRESH, HTTP_X_CSRFTOKEN=csrf).status_code == 200


def test_stale_cookie_does_not_block_public_endpoints(browser, customer):
    """An expired access cookie must not turn login, register or password reset into a 401."""
    browser.cookies["access_token"] = "expired.or.broken"
    csrf = get_csrf_token(browser)

    login = browser.post(LOGIN, {"email": customer.email, "password": PASSWORD}, format="json", HTTP_X_CSRFTOKEN=csrf)
    assert login.status_code == 200

    browser.cookies["access_token"] = "expired.or.broken"
    register = browser.post(
        "/api/auth/register/",
        {"first_name": "Ana", "last_name": "Anić", "email": "ana@example.com", "password": "Sigurna-Lozinka-2026!"},
        format="json", HTTP_X_CSRFTOKEN=csrf,
    )
    assert register.status_code == 201

    reset = browser.post("/api/auth/password-reset/", {"email": customer.email}, format="json", HTTP_X_CSRFTOKEN=csrf)
    assert reset.status_code == 200


# --- Refresh ----------------------------------------------------------------

def test_refresh_with_cookie_rotates_and_sets_new_cookies(browser, customer):
    csrf = browser_login(browser, customer)
    old_refresh = browser.cookies["refresh_token"].value

    response = browser.post(REFRESH, HTTP_X_CSRFTOKEN=csrf)

    assert response.status_code == 200
    assert "access" not in response.data and "refresh" not in response.data
    new_refresh = response.cookies["refresh_token"].value
    assert new_refresh != old_refresh
    assert response.cookies["access_token"].value
    assert refresh_works(old_refresh) is False     # rotation: the old one is blacklisted
    assert refresh_works(new_refresh) is True


def test_refresh_with_cookie_without_csrf_is_refused(browser, customer):
    browser_login(browser, customer)
    old_refresh = browser.cookies["refresh_token"].value

    response = browser.post(REFRESH)

    assert response.status_code == 403
    assert refresh_works(old_refresh) is True      # nothing was rotated


def test_failed_refresh_leaves_cookies_alone(browser, db):
    """A second tab's failed refresh must not delete the cookies the first tab just got."""
    browser.cookies["refresh_token"] = "expired.or.blacklisted"
    csrf = get_csrf_token(browser)

    response = browser.post(REFRESH, HTTP_X_CSRFTOKEN=csrf)

    assert response.status_code == 401
    assert "refresh_token" not in response.cookies
    assert "access_token" not in response.cookies


def test_refresh_with_body_returns_tokens_in_body(api_client, customer):
    """Clients without cookies (tests, a future mobile app) keep the body flow."""
    response = api_client.post(REFRESH, {"refresh": str(RefreshToken.for_user(customer))}, format="json")

    assert response.status_code == 200
    assert response.data["access"] and response.data["refresh"]
    assert "access_token" not in response.cookies


# --- Logout -----------------------------------------------------------------

def test_logout_with_cookie_blacklists_and_clears(browser, customer):
    csrf = browser_login(browser, customer)
    refresh = browser.cookies["refresh_token"].value

    response = browser.post(LOGOUT, HTTP_X_CSRFTOKEN=csrf)

    assert response.status_code == 200
    assert is_cleared(response, "access_token")
    assert is_cleared(response, "refresh_token")
    assert refresh_works(refresh) is False


def test_logout_with_cookie_without_csrf_is_refused(browser, customer):
    browser_login(browser, customer)
    refresh = browser.cookies["refresh_token"].value

    response = browser.post(LOGOUT)

    assert response.status_code == 403
    assert refresh_works(refresh) is True


def test_logout_always_clears_even_with_a_dead_token(browser, db):
    browser.cookies["refresh_token"] = "expired.or.blacklisted"
    csrf = get_csrf_token(browser)

    response = browser.post(LOGOUT, HTTP_X_CSRFTOKEN=csrf)

    assert response.status_code == 200
    assert is_cleared(response, "access_token")
    assert is_cleared(response, "refresh_token")


def test_logout_without_any_token_still_succeeds(api_client, db):
    response = api_client.post(LOGOUT)

    assert response.status_code == 200
    assert is_cleared(response, "refresh_token")


# --- Password change and account deletion -----------------------------------

def test_password_change_with_cookie_sets_new_cookies(browser, customer):
    csrf = browser_login(browser, customer)
    old_refresh = browser.cookies["refresh_token"].value

    response = browser.post(
        "/api/auth/password-change/",
        {"old_password": PASSWORD, "new_password": "Nova-Sigurna-Lozinka-2026!"},
        format="json", HTTP_X_CSRFTOKEN=csrf,
    )

    assert response.status_code == 200
    assert set(response.data) == {"detail"}
    assert refresh_works(old_refresh) is False
    assert refresh_works(response.cookies["refresh_token"].value) is True


def test_account_deletion_clears_cookies(browser, customer):
    csrf = browser_login(browser, customer)

    response = browser.delete(ME, {"password": PASSWORD}, format="json", HTTP_X_CSRFTOKEN=csrf)

    assert response.status_code == 204
    assert is_cleared(response, "access_token")
    assert is_cleared(response, "refresh_token")


# --- The whole flow, as the frontend will do it -----------------------------

def test_full_browser_session(browser, customer):
    csrf = browser_login(browser, customer)

    assert browser.get(ME).data["email"] == customer.email

    patch = browser.patch(ME, {"first_name": "Janko"}, format="json", HTTP_X_CSRFTOKEN=csrf)
    assert patch.status_code == 200

    assert browser.post(REFRESH, HTTP_X_CSRFTOKEN=csrf).status_code == 200
    assert browser.get(ME).status_code == 200      # works with the rotated cookies

    assert browser.post(LOGOUT, HTTP_X_CSRFTOKEN=csrf).status_code == 200
    assert browser.get(ME).status_code == 401      # cookies are gone
