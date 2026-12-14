"""
The same refresh token used twice at the same moment: it must rotate only once.

simplejwt checks the blacklist, then (a few queries later) writes the blacklist row.
To make the gap between the two reliably wide enough for a race, every test here
slows down blacklist() by a fraction of a second. With the row lock in place that
only makes the other requests wait; without it, they all slip through the gap.
"""
import threading
import time

import pytest
from django.db import connection
from rest_framework.test import APIClient
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

pytestmark = pytest.mark.django_db(transaction=True)

REFRESH = "/api/auth/token/refresh/"
LOGOUT = "/api/auth/token/logout/"


@pytest.fixture(autouse=True)
def slow_blacklist(monkeypatch):
    original = RefreshToken.blacklist

    def slow(self):
        time.sleep(0.3)
        return original(self)

    monkeypatch.setattr(RefreshToken, "blacklist", slow)


def run_at_once(*functions, stagger=0.0):
    """Start all functions together; with stagger, each one starts that much after the previous."""
    barrier = threading.Barrier(len(functions))
    results = [None] * len(functions)

    def worker(index, fn):
        try:
            barrier.wait(timeout=10)
            time.sleep(index * stagger)
            results[index] = fn()
        except Exception as exc:
            results[index] = exc
        finally:
            connection.close()

    threads = [threading.Thread(target=worker, args=(i, fn)) for i, fn in enumerate(functions)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)
    return results


def post(url, token):
    return lambda: APIClient().post(url, {"refresh": token}, format="json").status_code


def test_same_refresh_token_sent_four_times_at_once_rotates_once(customer):
    token = str(RefreshToken.for_user(customer))

    results = run_at_once(*[post(REFRESH, token) for _ in range(4)])

    assert sorted(results) == [200, 401, 401, 401], results
    assert OutstandingToken.objects.filter(user=customer).count() == 2       # the old token and exactly one new one
    assert BlacklistedToken.objects.count() == 1                             # the old one


def test_refresh_during_logout_gets_nothing(customer):
    token = str(RefreshToken.for_user(customer))

    # Logout starts first and is still busy blacklisting when the refresh arrives.
    results = run_at_once(post(LOGOUT, token), post(REFRESH, token), stagger=0.1)

    assert results == [200, 401], results
    assert OutstandingToken.objects.filter(user=customer).count() == 1       # no new token was issued
    assert BlacklistedToken.objects.count() == 1
