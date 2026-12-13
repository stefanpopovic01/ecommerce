"""
The Django admin is for superusers (the developer) only.

Our dashboard staff have is_staff, which Django's admin normally treats as
"may use the admin". Two layers stop that: SuperuserAdminLoginForm refuses them
at login, and has_permission (accounts/admin.py) refuses them on every page.
"""
import importlib

import pytest
from django.test import override_settings
from django.urls import clear_url_caches, reverse

from conftest import PASSWORD

pytestmark = pytest.mark.django_db


def admin_login(client, user, password=PASSWORD):
    return client.post(reverse("admin:login"), {"username": user.email, "password": password})


def is_logged_in(client):
    return "_auth_user_id" in client.session


def login_errors(response):
    return response.context["form"].non_field_errors()


# --- Login form -------------------------------------------------------------

def test_superuser_can_log_in_and_open_admin(client, superuser):
    response = admin_login(client, superuser)

    assert response.status_code == 302
    assert is_logged_in(client)
    assert client.get(reverse("admin:index")).status_code == 200


def test_staff_with_correct_password_is_refused_at_login(client, staff_member):
    response = admin_login(client, staff_member)

    assert response.status_code == 200      # the login page again, with an error
    assert login_errors(response)
    assert not is_logged_in(client)         # no admin session was created


def test_staff_refusal_looks_like_a_wrong_password(client, staff_member):
    """The admin must not confirm that a staff member's password is correct."""
    correct = admin_login(client, staff_member)
    wrong = admin_login(client, staff_member, password="wrong-password")

    assert login_errors(correct) == login_errors(wrong)


def test_customer_is_refused_at_login(client, customer):
    response = admin_login(client, customer)

    assert response.status_code == 200
    assert not is_logged_in(client)


# --- has_permission on every page --------------------------------------------

@pytest.mark.parametrize("who", ["staff_member", "customer"])
def test_existing_session_without_superuser_is_sent_to_login(client, request, who):
    """force_login skips the login form, like a session that already existed."""
    client.force_login(request.getfixturevalue(who))

    response = client.get(reverse("admin:index"))

    assert response.status_code == 302
    assert response["Location"].startswith(reverse("admin:login"))


def test_inactive_superuser_is_sent_to_login(client, superuser):
    client.force_login(superuser)
    superuser.is_active = False
    superuser.save()

    response = client.get(reverse("admin:index"))

    assert response.status_code == 302


# --- ADMIN_URL ----------------------------------------------------------------

def reload_urls():
    """URL patterns are built when core/urls.py is imported, so a changed setting
    only takes effect after re-importing it and clearing Django's URL caches."""
    importlib.reload(importlib.import_module("core.urls"))
    clear_url_caches()


@pytest.fixture
def admin_at_secret_url():
    with override_settings(ADMIN_URL="tajni-ulaz/"):
        reload_urls()
        yield
    reload_urls()   # back to the normal URLs for the following tests


def test_admin_lives_at_admin_url(client, superuser, admin_at_secret_url):
    client.force_login(superuser)

    assert reverse("admin:index") == "/tajni-ulaz/"
    assert client.get("/tajni-ulaz/").status_code == 200
    assert client.get("/admin/").status_code == 404
