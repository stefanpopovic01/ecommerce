"""
The mail server is down: the account is still created, the request still succeeds,
and the failure is logged (and so reaches Sentry).

Real commits here (transaction=True). In a normal test everything runs inside one
transaction that never commits, so on_commit callbacks never fire on their own and
a test couldn't tell whether the email really waits for the commit.
"""
import logging
import smtplib

import pytest

from accounts.models import User
from conftest import PASSWORD

pytestmark = pytest.mark.django_db(transaction=True)


@pytest.fixture
def mail_server_down(monkeypatch):
    def fail(*args, **kwargs):
        raise smtplib.SMTPServerDisconnected("Connection unexpectedly closed")

    monkeypatch.setattr("accounts.services.send_mail", fail)


def logged_mail_failure(caplog):
    return any(r.levelno == logging.ERROR and r.exc_info and r.exc_info[0] is smtplib.SMTPServerDisconnected
               for r in caplog.records)


def test_register_succeeds_when_the_verification_email_fails(api_client, mail_server_down, caplog):
    response = api_client.post("/api/auth/register/", {
        "first_name": "Marko", "last_name": "Petrović", "email": "marko@example.com", "password": PASSWORD,
    }, format="json")

    assert response.status_code == 201
    assert User.objects.filter(email="marko@example.com").exists()
    assert logged_mail_failure(caplog)


def test_staff_invite_succeeds_when_the_invite_email_fails(client_for, staff_admin, mail_server_down, caplog):
    response = client_for(staff_admin).post("/api/staff/users/invite-staff/", {
        "email": "novi@example.com", "first_name": "Novi", "last_name": "Radnik", "groups": ["Podrška"],
    }, format="json")

    assert response.status_code == 201
    assert User.objects.filter(email="novi@example.com", is_staff=True).exists()
    assert logged_mail_failure(caplog)
