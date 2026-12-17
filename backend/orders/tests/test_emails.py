"""
Step 8: order emails, sent only after the transaction commits.

Normal tests never commit (each test is rolled back), so on_commit callbacks never run.
django_capture_on_commit_callbacks(execute=True) runs them as if the commit happened.
"""
from decimal import Decimal

import pytest

from cart.models import Cart, CartItem, new_cart_token
from catalog.inventory import adjust_stock
from catalog.models import Product
from catalog.services import create_product
from orders import emails, services
from orders.emails import rsd
from orders.services import CheckoutError, place_order
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db

D = Decimal
ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}


@pytest.fixture
def shop():
    majica = create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE, variants=[
        {"sku": "MAJ-M", "price": D("1990.00"), "stock": 10, "attributes": {"size": "M"}},
    ]).variants.get()
    delivery = ShippingMethod.objects.create(name="Dostava na adresu", price=D("450.00"))
    pickup = ShippingMethod.objects.create(name="Lično preuzimanje", price=D("0.00"), requires_address=False)
    return {"majica": majica, "delivery": delivery, "pickup": pickup}


def make_cart(shop, user=None, quantity=2):
    cart = Cart.objects.create(user=user) if user else Cart.objects.create(token=new_cart_token())
    CartItem.objects.create(cart=cart, variant=shop["majica"], quantity=quantity, price_at_add=D("1990.00"))
    return cart


def checkout(cart, method, user=None):
    total = D("1990.00") * cart.items.get().quantity + method.price
    return place_order(cart_id=cart.pk, user=user, cart_token=cart.token, email="kupac@example.com",
                       phone="+381601234567", shipping_method_id=method.pk,
                       shipping_address=ADDRESS if method.requires_address else {},
                       billing_address=ADDRESS, expected_total=total)


# --- Confirmation ------------------------------------------------------------------------

def test_confirmation_after_checkout(shop, mailoutbox, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        order, _ = checkout(make_cart(shop), shop["delivery"])

    assert len(mailoutbox) == 1
    mail = mailoutbox[0]
    assert mail.to == ["kupac@example.com"]
    assert mail.subject == f"Porudžbina {order.order_number} je primljena"
    assert "Zdravo Marko," in mail.body
    assert "2 × Majica (M) — 3.980,00 RSD" in mail.body
    assert "Ukupno: 4.430,00 RSD (PDV uključen: 738,33 RSD)" in mail.body
    assert "Knez Mihailova 1" in mail.body


def test_guest_link_in_the_email_opens_the_order(shop, mailoutbox, django_capture_on_commit_callbacks, client):
    with django_capture_on_commit_callbacks(execute=True):
        order, _ = checkout(make_cart(shop), shop["delivery"])

    link = next(line for line in mailoutbox[0].body.splitlines() if "/porudzbina" in line)
    page, token = link.strip().split("#")
    assert page == "http://localhost:3000/porudzbina"    # the token is only in the fragment, never in the path
    response = client.get("/api/orders/guest/", HTTP_X_ORDER_TOKEN=token)   # what the frontend page does with it
    assert response.json()["order_number"] == order.order_number


def test_customer_gets_link_to_order_page(shop, make_user, mailoutbox, django_capture_on_commit_callbacks):
    user = make_user()
    with django_capture_on_commit_callbacks(execute=True):
        order, _ = checkout(make_cart(shop, user=user), shop["delivery"], user=user)
    assert f"http://localhost:3000/nalog/porudzbine/{order.order_number}" in mailoutbox[0].body


def test_pickup_confirmation_has_no_address(shop, mailoutbox, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        checkout(make_cart(shop), shop["pickup"])
    body = mailoutbox[0].body
    assert "spremna za preuzimanje" in body
    assert "Knez Mihailova" not in body


def test_retry_does_not_send_twice(shop, mailoutbox, django_capture_on_commit_callbacks):
    cart = make_cart(shop)
    with django_capture_on_commit_callbacks(execute=True):
        checkout(cart, shop["delivery"])
        checkout(cart, shop["delivery"])                       # double submit
    assert len(mailoutbox) == 1


def test_failed_checkout_sends_nothing(shop, mailoutbox, django_capture_on_commit_callbacks):
    adjust_stock(shop["majica"], 1)
    with django_capture_on_commit_callbacks(execute=True):
        with pytest.raises(CheckoutError):
            checkout(make_cart(shop), shop["delivery"])
    assert mailoutbox == []


def test_mail_server_failure_does_not_break_checkout(shop, mailoutbox, django_capture_on_commit_callbacks,
                                                     monkeypatch):
    def broken(*args, **kwargs):
        raise ConnectionRefusedError("SMTP down")
    monkeypatch.setattr(emails, "send_mail", broken)

    with django_capture_on_commit_callbacks(execute=True):
        order, created = checkout(make_cart(shop), shop["delivery"])   # robust=True: logged, not raised

    assert created and order.pk
    assert mailoutbox == []


# --- Staff actions -------------------------------------------------------------------------

def test_shipped_email_with_tracking_and_cash_amount(shop, mailoutbox, django_capture_on_commit_callbacks):
    order, _ = checkout(make_cart(shop), shop["delivery"])
    services.confirm_order(order, by=None)
    services.pack_order(order, by=None)

    with django_capture_on_commit_callbacks(execute=True):
        services.ship_order(order, by=None, tracking_number="DE123456789RS")

    assert len(mailoutbox) == 1
    body = mailoutbox[0].body
    assert "Broj pošiljke: DE123456789RS" in body
    assert "Kuriru pripremite 4.430,00 RSD" in body


def test_cancelled_email_does_not_show_internal_reason(shop, mailoutbox, django_capture_on_commit_callbacks):
    order, _ = checkout(make_cart(shop), shop["delivery"])

    with django_capture_on_commit_callbacks(execute=True):
        services.cancel_order(order, by=None, reason="Kupac neljubazan na telefonu")

    assert mailoutbox[0].subject == f"Porudžbina {order.order_number} je otkazana"
    assert "neljubazan" not in mailoutbox[0].body                 # staff's reason stays internal


def test_other_actions_send_no_email(shop, mailoutbox, django_capture_on_commit_callbacks):
    order, _ = checkout(make_cart(shop), shop["delivery"])
    with django_capture_on_commit_callbacks(execute=True):
        services.confirm_order(order, by=None)
        services.pack_order(order, by=None)
        services.add_note(order, by=None, note="Interno")
    assert mailoutbox == []


def test_rsd_format():
    assert rsd(D("4430")) == "4.430,00 RSD"
    assert rsd(D("1234567.5")) == "1.234.567,50 RSD"
    assert rsd(D("0")) == "0,00 RSD"