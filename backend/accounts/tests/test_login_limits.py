"""
Failed logins are limited per email, across IPs (accounts/login_limits.py).

Each attempt comes from its own IP, so the per-IP login limit never fires and only
the per-email one is tested. The rate is 10 failures an hour.
"""
import logging

import pytest
from django.core.cache import cache
from django.urls import reverse
from rest_framework.test import APIClient

from accounts import login_limits
from accounts.tests.helpers import uid_and_token
from conftest import PASSWORD

pytestmark = pytest.mark.django_db

LOGIN = "/api/auth/login/"
WRONG = "Pogresna-lozinka-1"


def login(n, email="kupac@example.com", password=WRONG):
    """One login attempt from its own address, 198.51.100.<n>."""
    return APIClient().post(LOGIN, {"email": email, "password": password}, REMOTE_ADDR=f"198.51.100.{n}")


def use_up(email="kupac@example.com", failures=10):
    for n in range(failures):
        assert login(n, email).status_code == 401


def test_ten_failures_from_ten_ips_block_the_account_even_with_the_right_password(customer, caplog):
    with caplog.at_level(logging.WARNING, logger="accounts.login_limits"):
        for n in range(10):
            # The case and spaces of the address don't make a new count.
            email = "KUPAC@example.com " if n % 2 else "kupac@example.com"
            assert login(n, email).status_code == 401

    blocked = login(50, password=PASSWORD)
    assert blocked.status_code == 429
    assert "reset your password" in blocked.data["detail"]
    assert "access_token" not in blocked.cookies
    # Logged once, when the limit was reached, and never with the address.
    assert [r.getMessage() for r in caplog.records].count(
        f"Failed-login limit reached for an account (key {login_limits._digest('kupac@example.com')[:12]})") == 1
    assert "kupac" not in caplog.text.lower()


def test_successful_logins_do_not_count(customer):
    use_up(failures=9)
    for n in range(20, 25):
        assert login(n, password=PASSWORD).status_code == 200
    assert login(30).status_code == 401           # the 10th failure
    assert login(31, password=PASSWORD).status_code == 429


def test_other_accounts_are_not_affected(customer, make_user):
    make_user(email="drugi@example.com")
    use_up()
    assert login(50, email="drugi@example.com", password=PASSWORD).status_code == 200


def test_unknown_email_is_limited_the_same_way(db):
    """Otherwise a 429 (or its absence) would tell which emails have accounts."""
    use_up(email="nepostoji@example.com")
    assert login(50, email="nepostoji@example.com").status_code == 429


def test_failures_older_than_an_hour_no_longer_count(customer, monkeypatch):
    start = login_limits._now()
    use_up()
    monkeypatch.setattr(login_limits, "_now", lambda: start + 3601)
    assert login(50, password=PASSWORD).status_code == 200


def test_password_reset_clears_the_count(customer, mailoutbox):
    """The way back in for a customer someone locked out on purpose."""
    use_up()
    client = APIClient()
    assert client.post("/api/auth/password-reset/", {"email": "kupac@example.com"}).status_code == 200
    uid, token = uid_and_token(mailoutbox[-1])
    new_password = "Nova-Lozinka-2026"
    confirmed = client.post("/api/auth/password-reset/confirm/", {"uid": uid, "token": token, "password": new_password})
    assert confirmed.status_code == 200, confirmed.data

    assert login(50, password=new_password).status_code == 200


def test_the_cache_holds_a_hash_not_the_email(customer):
    login(1)
    key = login_limits._key("kupac@example.com")
    assert "kupac" not in key
    assert len(cache.get(key)) == 1


# --- The Django admin login shares the count ---------------------------------------

def admin_login(client, email, password):
    return client.post(reverse("admin:login"), {"username": email, "password": password})


def test_api_failures_block_the_admin_login(client, superuser):
    use_up(email=superuser.email)

    response = admin_login(client, superuser.email, PASSWORD)

    assert "Too many login attempts" in str(response.context["form"].non_field_errors())
    assert "_auth_user_id" not in client.session


def test_admin_failures_count_toward_the_api_limit(client, superuser):
    for _ in range(5):
        admin_login(client, superuser.email, WRONG)
    use_up(email=superuser.email, failures=5)

    assert login(50, email=superuser.email, password=PASSWORD).status_code == 429


def test_staff_right_password_at_the_admin_counts_as_a_failure(client, make_user):
    """The admin is for superusers. It answers a staff member's right password like a
    wrong one, so the count must treat it the same way too."""
    staff = make_user(email="magacin@example.com", is_staff=True)
    for _ in range(10):
        admin_login(client, staff.email, PASSWORD)

    assert login(50, email=staff.email, password=PASSWORD).status_code == 429
