"""
The cleanup_carts command.
"""
from datetime import timedelta
from decimal import Decimal
from io import StringIO

import pytest
from django.core.management import call_command
from django.utils import timezone

from cart.models import Cart, CartItem, new_cart_token
from catalog.models import Product
from catalog.services import create_product

pytestmark = pytest.mark.django_db


@pytest.fixture
def variant():
    return create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE,
                          variants=[{"sku": "MAJ-M", "price": Decimal("1990.00"), "stock": 5}]).variants.get()


def cart(variant=None, user=None, days_old=0, status=Cart.Status.ACTIVE):
    c = Cart.objects.create(user=user, token=None if user else new_cart_token(), status=status)
    if variant:
        CartItem.objects.create(cart=c, variant=variant, quantity=1, price_at_add=variant.price)
    Cart.objects.filter(pk=c.pk).update(updated_at=timezone.now() - timedelta(days=days_old))  # age it
    return c


def run(*args):
    out = StringIO()
    call_command("cleanup_carts", *args, stdout=out)
    return out.getvalue()


def status_of(c):
    found = Cart.objects.filter(pk=c.pk).first()
    return found.status if found else "deleted"


def test_old_guest_cart_is_abandoned_recent_one_is_not(variant):
    old, recent = cart(variant, days_old=31), cart(variant, days_old=29)
    run()
    assert (status_of(old), status_of(recent)) == ("abandoned", "active")


def test_customer_carts_get_more_time(variant, make_user):
    month = cart(variant, user=make_user(email="a@example.com"), days_old=31)
    quarter = cart(variant, user=make_user(email="b@example.com"), days_old=91)
    run()
    assert (status_of(month), status_of(quarter)) == ("active", "abandoned")


def test_empty_guest_carts_are_deleted_after_a_week(variant):
    empty_old, empty_new, full_old = cart(days_old=8), cart(days_old=2), cart(variant, days_old=8)
    run()
    assert (status_of(empty_old), status_of(empty_new), status_of(full_old)) == ("deleted", "active", "active")


def test_old_abandoned_carts_are_deleted_with_their_items(variant):
    old = cart(variant, days_old=181, status=Cart.Status.ABANDONED)
    run()
    assert status_of(old) == "deleted"
    assert not CartItem.objects.exists()


def test_converted_carts_are_never_touched(variant):
    converted = cart(variant, days_old=1000, status=Cart.Status.CONVERTED)
    run()
    assert status_of(converted) == "converted"


def test_dry_run_changes_nothing(variant):
    old = cart(variant, days_old=31)
    output = run("--dry-run")
    assert "1 guest carts marked abandoned" in output
    assert status_of(old) == "active"


def test_abandoned_customer_cart_lets_them_start_a_new_one(variant, make_user):
    user = make_user()
    cart(variant, user=user, days_old=91)
    run()
    Cart.objects.create(user=user)          # one-active-cart constraint no longer blocks it
    assert Cart.objects.filter(user=user, status="active").count() == 1


def test_running_twice_is_safe(variant):
    cart(variant, days_old=31)
    run()
    assert "0 guest carts marked abandoned" in run()