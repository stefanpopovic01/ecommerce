"""
The mail server is down. After a save (register, staff invite): the account is still
created, the request still succeeds, and the failure is logged (and so reaches Sentry).
An email sent on its own (resend verification, the deletion link, staff sending a reset
or verification): a 503 "try again", logged too (accounts/mail.py).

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


# --- Emails sent on their own: a 503 "try again", not a 500 ---------------------------

def assert_email_not_sent(response, caplog, user):
    assert response.status_code == 503
    assert response.data == {"code": "email_not_sent",
                             "detail": "The email could not be sent right now. Try again in a few minutes."}
    assert logged_mail_failure(caplog)
    # The user's id, never the address. (The log filter would redact an address anyway, to
    # "[email]"; checking for the id is what shows the message itself carries no address.)
    assert any(f"failed for user {user.pk}" in record.getMessage() for record in caplog.records)


def test_resend_verification_is_503_when_the_mail_server_fails(client_for, customer, mail_server_down, caplog):
    response = client_for(customer).post("/api/auth/verify-email/resend/")
    assert_email_not_sent(response, caplog, customer)


def test_deletion_link_request_is_503_when_the_mail_server_fails(client_for, make_user, mail_server_down, caplog):
    google_only = make_user(email="google@gmail.com", password=None)   # only these get a deletion link

    response = client_for(google_only).post("/api/auth/me/delete/request/")

    assert_email_not_sent(response, caplog, google_only)
    assert User.objects.filter(pk=google_only.pk).exists()


@pytest.mark.parametrize("action", ["send-password-reset", "resend-verification"])
def test_staff_email_actions_are_503_when_the_mail_server_fails(client_for, staff_admin, customer,
                                                                mail_server_down, caplog, action):
    response = client_for(staff_admin).post(f"/api/staff/users/{customer.pk}/{action}/")
    assert_email_not_sent(response, caplog, customer)


def test_a_bug_while_sending_stays_a_500(client_for, customer, monkeypatch):
    """Only mail server failures become "try again"; a bug in our code must stay loud."""
    def broken(*args, **kwargs):
        raise KeyError("first_name")

    monkeypatch.setattr("accounts.services.send_mail", broken)

    with pytest.raises(KeyError):        # the test client re-raises what would be a 500
        client_for(customer).post("/api/auth/verify-email/resend/")
