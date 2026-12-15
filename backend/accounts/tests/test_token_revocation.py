"""
Tokens stop working the moment the password changes (CHECK_REVOKE_TOKEN).

Every token carries a fingerprint of the user's stored password hash. Without
this check, a stolen access token would keep working for up to 10 minutes
after the password change, because access tokens are never looked up in the
blacklist.
"""
import pytest
from rest_framework.test import APIClient
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.models import User
from accounts.services import reset_password
from conftest import PASSWORD

pytestmark = pytest.mark.django_db

ME = "/api/auth/me/"
REFRESH = "/api/auth/token/refresh/"
NEW_PASSWORD = "Nova-Sigurna-Lozinka-2026!"


def refused_because_password_changed(response):
    return response.status_code == 401 and response.data["code"] == "password_changed"


# --- Access tokens ----------------------------------------------------------

def test_other_device_is_locked_out_immediately_after_password_change(client_for, customer):
    other_device = client_for(customer)
    this_device = client_for(customer)
    assert other_device.get(ME).status_code == 200

    this_device.post(
        "/api/auth/password-change/", {"old_password": PASSWORD, "new_password": NEW_PASSWORD}, format="json"
    )

    # Same access token, still within its 10 minutes, but no longer accepted.
    assert refused_because_password_changed(other_device.get(ME))


def test_access_token_refused_after_password_reset(client_for, customer):
    client = client_for(customer)

    reset_password(customer, NEW_PASSWORD)

    assert refused_because_password_changed(client.get(ME))


def test_password_reset_also_blacklists_every_earlier_refresh_token(customer):
    """A second lock behind the fingerprint. A refresh request can't show it (the fingerprint
    refuses the old token first), so the blacklist rows are checked directly: if the
    fingerprint check were ever turned off, the old refresh tokens must still be dead."""
    phone, laptop = RefreshToken.for_user(customer), RefreshToken.for_user(customer)

    reset_password(customer, NEW_PASSWORD)

    blacklisted = set(BlacklistedToken.objects.values_list("token__jti", flat=True))
    assert {phone["jti"], laptop["jti"]} <= blacklisted


def test_access_cookie_refused_after_password_change(customer):
    browser = APIClient(enforce_csrf_checks=True)
    browser.cookies["access_token"] = str(RefreshToken.for_user(customer).access_token)

    customer.set_password(NEW_PASSWORD)
    customer.save()

    assert refused_because_password_changed(browser.get(ME))


def test_tokens_issued_after_the_change_work(client_for, customer):
    customer.set_password(NEW_PASSWORD)
    customer.save()

    assert client_for(customer).get(ME).status_code == 200


# --- Refresh tokens ---------------------------------------------------------

def test_refresh_refused_when_password_hash_changed_and_nothing_rotated(customer):
    """
    Django re-hashes the password on login after an upgrade (more PBKDF2 iterations):
    same password, different stored hash, and the refresh tokens are NOT blacklisted.
    set_password with the same password gives a new salt, so it simulates exactly that.
    """
    refresh = RefreshToken.for_user(customer)
    customer.set_password(PASSWORD)
    customer.save()

    response = APIClient().post(REFRESH, {"refresh": str(refresh)}, format="json")

    assert refused_because_password_changed(response)
    assert not BlacklistedToken.objects.exists()    # refused before rotation


def test_refresh_with_unchanged_password_still_works(customer):
    response = APIClient().post(REFRESH, {"refresh": str(RefreshToken.for_user(customer))}, format="json")

    assert response.status_code == 200
    # The new access token carries the fingerprint and works.
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.data['access']}")
    assert client.get(ME).status_code == 200


def test_refresh_for_deleted_user_is_401_not_500(customer):
    """simplejwt's own refresh would crash with DoesNotExist here; ours answers 401."""
    refresh = RefreshToken.for_user(customer)
    User.objects.filter(pk=customer.pk).delete()    # bypasses delete_account, so nothing is blacklisted

    response = APIClient().post(REFRESH, {"refresh": str(refresh)}, format="json")

    assert response.status_code == 401
