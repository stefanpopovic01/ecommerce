"""
Step 7a: the status machine and what each staff action does to stock, payments and shipments.
"""
from decimal import Decimal

import pytest
from django.db.models import Sum

from cart.models import Cart, CartItem, new_cart_token
from catalog.models import Inventory, Product, StockMovement
from catalog.services import create_product
from orders import services
from orders.models import Order, Shipment
from orders.services import OrderActionError, place_order
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db

D = Decimal
ADDRESS = {"full_name": "Marko Petrović", "line1": "Knez Mihailova 1", "city": "Beograd",
           "postal_code": "11000", "country": "RS"}


@pytest.fixture
def shop():
    majica = create_product(name="Majica", slug="majica", status=Product.Status.ACTIVE, variants=[
        {"sku": "MAJ-M", "price": D("1990.00"), "stock": 10},
    ]).variants.get()
    delivery = ShippingMethod.objects.create(name="Dostava na adresu", price=D("450.00"))
    pickup = ShippingMethod.objects.create(name="Lično preuzimanje", price=D("0.00"), requires_address=False)
    return {"majica": majica, "delivery": delivery, "pickup": pickup}


@pytest.fixture
def staff(make_user):
    return make_user(email="staff@example.com", is_staff=True)


def place(shop, method="delivery", quantity=2):
    cart = Cart.objects.create(token=new_cart_token())
    CartItem.objects.create(cart=cart, variant=shop["majica"], quantity=quantity, price_at_add=D("1990.00"))
    method = shop[method]
    total = D("1990.00") * quantity + method.price
    order, _ = place_order(cart_id=cart.pk, user=None, cart_token=cart.token, email="kupac@example.com",
                           phone="+381601234567", shipping_method_id=method.pk,
                           shipping_address=ADDRESS if method.requires_address else {},
                           billing_address=ADDRESS, expected_total=total)
    return order


def shelf(shop):
    return Inventory.objects.get(variant=shop["majica"]).quantity


def history_adds_up(shop):
    """Every stock movement summed must equal what's on the shelf now (10 at the start)."""
    total = StockMovement.objects.filter(variant=shop["majica"]).aggregate(s=Sum("quantity_change"))["s"]
    return total == shelf(shop)


def ship(order, staff, number="DE123456789RS"):
    services.confirm_order(order, by=staff)
    services.pack_order(order, by=staff)
    return services.ship_order(order, by=staff, tracking_number=number)


# --- The happy path -------------------------------------------------------------------

def test_full_cod_life_of_an_order(shop, staff):
    order = place(shop)                                              # 2 × 1990 + 450 = 4430
    ship(order, staff)
    services.deliver_order(order, by=staff)
    order = services.mark_paid(order, by=staff, note="Isplata kurira 15.12.")

    order.refresh_from_db()
    assert (order.status, order.payment_status) == ("delivered", "paid")
    assert order.payments.get().status == "succeeded"

    shipment = order.shipments.get()
    assert (shipment.courier, shipment.tracking_number, shipment.status) == ("manual", "DE123456789RS", "delivered")
    assert shipment.cod_amount == D("4430.00")                       # courier collects the full amount
    assert shipment.shipped_at and shipment.delivered_at

    timeline = list(order.events.values_list("type", "from_value", "to_value"))
    assert timeline == [
        ("status_changed", "", "pending"),
        ("status_changed", "pending", "confirmed"),
        ("status_changed", "confirmed", "packed"),
        ("status_changed", "packed", "shipped"),
        ("shipment_created", "", ""),
        ("status_changed", "shipped", "delivered"),
        ("payment_changed", "unpaid", "paid"),
    ]
    assert order.events.exclude(to_value="pending").filter(created_by=staff).count() == 6
    assert shelf(shop) == 8 and history_adds_up(shop)


# --- The machine refuses impossible moves ----------------------------------------------------

@pytest.mark.parametrize("steps, action", [
    ([], "pack_order"),                                              # pending can't skip to packed
    ([], "deliver_order"),
    (["confirm_order"], "confirm_order"),                            # not twice
    (["confirm_order"], "deliver_order"),
    (["cancel"], "confirm_order"),                                   # cancelled is final
    (["cancel"], "pack_order"),
])
def test_impossible_moves_are_refused(shop, staff, steps, action):
    order = place(shop)
    for step in steps:
        if step == "cancel":
            services.cancel_order(order, by=staff, reason="Kupac odustao")
        else:
            getattr(services, step)(order, by=staff)
    status_before = Order.objects.get(pk=order.pk).status

    with pytest.raises(OrderActionError) as e:
        getattr(services, action)(order, by=staff)

    assert e.value.code == "invalid_transition"
    assert Order.objects.get(pk=order.pk).status == status_before


def test_shipped_order_cannot_be_cancelled(shop, staff):
    order = place(shop)
    ship(order, staff)
    with pytest.raises(OrderActionError):
        services.cancel_order(order, by=staff, reason="Prekasno")


def test_delivered_order_cannot_go_back(shop, staff):
    order = place(shop)
    ship(order, staff)
    services.deliver_order(order, by=staff)
    for action in ["confirm_order", "pack_order", "ship_order", "deliver_order"]:
        with pytest.raises(OrderActionError):
            getattr(services, action)(order, by=staff)


# --- Cancel ---------------------------------------------------------------------------------

def test_cancel_puts_stock_back_and_fails_the_payment(shop, staff):
    order = place(shop)
    assert shelf(shop) == 8

    services.cancel_order(order, by=staff, reason="Kupac se ne javlja na telefon")

    order.refresh_from_db()
    assert order.status == "cancelled"
    assert shelf(shop) == 10 and history_adds_up(shop)
    returned = order.stock_movements.get(reason="return")
    assert (returned.quantity_change, returned.created_by) == (2, staff)
    assert order.payments.get().status == "failed"
    assert order.events.last().note == "Kupac se ne javlja na telefon"


def test_cancel_needs_a_reason(shop, staff):
    order = place(shop)
    with pytest.raises(OrderActionError) as e:
        services.cancel_order(order, by=staff, reason="  ")
    assert e.value.code == "reason_required"
    assert shelf(shop) == 8


def test_packed_order_can_still_be_cancelled(shop, staff):
    order = place(shop)
    services.confirm_order(order, by=staff)
    services.pack_order(order, by=staff)
    services.cancel_order(order, by=staff, reason="Pogrešna veličina")
    assert shelf(shop) == 10


# --- Ship ----------------------------------------------------------------------------------

def test_manual_shipping_needs_a_tracking_number(shop, staff):
    order = place(shop)
    services.confirm_order(order, by=staff)
    services.pack_order(order, by=staff)

    with pytest.raises(OrderActionError) as e:
        services.ship_order(order, by=staff, tracking_number="")

    assert e.value.code == "courier_error"
    assert Order.objects.get(pk=order.pk).status == "packed"          # status change rolled back too
    assert not Shipment.objects.exists()


def test_same_tracking_number_twice_is_refused(shop, staff):
    ship(place(shop), staff, number="DE111")
    second = place(shop)
    with pytest.raises(OrderActionError) as e:
        ship(second, staff, number="DE111")
    assert e.value.code == "duplicate_tracking"
    assert Order.objects.get(pk=second.pk).status == "packed"


# --- Return -------------------------------------------------------------------------------------

def test_undelivered_package_comes_back(shop, staff):
    order = place(shop)
    ship(order, staff)

    services.return_order(order, by=staff, note="Kupac nije preuzeo")

    order.refresh_from_db()
    assert order.status == "returned"
    assert order.shipments.get().status == "returned"
    assert shelf(shop) == 10 and history_adds_up(shop)


def test_damaged_return_is_not_restocked(shop, staff):
    order = place(shop)
    ship(order, staff)
    services.return_order(order, by=staff, restock=False, note="Oštećeno u transportu")
    assert shelf(shop) == 8
    assert not order.stock_movements.filter(reason="return").exists()


def test_withdrawal_after_delivery_keeps_shipment_delivered(shop, staff):
    order = place(shop)
    ship(order, staff)
    services.deliver_order(order, by=staff)
    services.return_order(order, by=staff, note="Odustanak u roku od 14 dana")
    assert order.shipments.get().status == "delivered"                # it *was* delivered
    assert shelf(shop) == 10


def test_undelivered_return_fails_the_cod_payment(shop, staff):
    order = place(shop)
    ship(order, staff)

    order = services.return_order(order, by=staff, note="Kupac nije preuzeo")

    assert order.payment_status == "unpaid"                            # nothing was ever paid
    assert order.payments.get().status == "failed"                     # the courier collected no cash
    assert "mark_paid" not in services.available_actions(order)
    with pytest.raises(OrderActionError) as e:
        services.mark_paid(order, by=staff)
    assert e.value.code == "not_shipped"


def test_withdrawal_before_the_courier_payout_can_still_be_paid_and_refunded(shop, staff):
    order = place(shop)
    ship(order, staff)
    services.deliver_order(order, by=staff)
    order = services.return_order(order, by=staff, note="Odustanak u roku od 14 dana")
    assert order.payments.get().status == "pending"                    # the courier has the cash

    assert "mark_paid" in services.available_actions(order)
    order = services.mark_paid(order, by=staff, note="Isplata kurira stigla")
    assert (order.payment_status, order.payments.get().status) == ("paid", "succeeded")

    assert "mark_refunded" in services.available_actions(order)
    order = services.mark_refunded(order, by=staff, note="Vraćeno kupcu")
    assert (order.payment_status, order.payments.get().status) == ("refunded", "refunded")


# --- Payments ---------------------------------------------------------------------------------

def test_cannot_mark_paid_before_shipping(shop, staff):
    order = place(shop)
    services.confirm_order(order, by=staff)
    with pytest.raises(OrderActionError) as e:
        services.mark_paid(order, by=staff)
    assert e.value.code == "not_shipped"


def test_cannot_mark_paid_twice(shop, staff):
    order = place(shop)
    ship(order, staff)
    services.mark_paid(order, by=staff)
    with pytest.raises(OrderActionError) as e:
        services.mark_paid(order, by=staff)
    assert e.value.code == "invalid_payment_change"


def test_refund_after_paid_return(shop, staff):
    order = place(shop)
    ship(order, staff)
    services.deliver_order(order, by=staff)
    services.mark_paid(order, by=staff)
    services.return_order(order, by=staff)

    order = services.mark_refunded(order, by=staff, note="Uplaćeno na račun kupca")

    assert order.payment_status == "refunded"
    assert order.payments.get().status == "refunded"


def test_refund_only_for_returned_and_paid(shop, staff):
    order = place(shop)
    ship(order, staff)
    services.mark_paid(order, by=staff)
    with pytest.raises(OrderActionError) as e:                         # still shipped
        services.mark_refunded(order, by=staff)
    assert e.value.code == "not_returned"

    cancelled = place(shop)
    services.cancel_order(cancelled, by=staff, reason="Odustao")
    assert "mark_refunded" not in services.available_actions(cancelled)
    with pytest.raises(OrderActionError) as e:                         # cancelled: never paid
        services.mark_refunded(cancelled, by=staff)
    assert e.value.code == "not_returned"

    unpaid = place(shop)
    ship(unpaid, staff, number="DE000000002RS")
    services.return_order(unpaid, by=staff)
    with pytest.raises(OrderActionError) as e:                         # returned, nothing to refund
        services.mark_refunded(unpaid, by=staff)
    assert e.value.code == "invalid_payment_change"


# --- Pickup orders ---------------------------------------------------------------------------------

def test_pickup_order_is_collected_not_shipped(shop, staff):
    order = place(shop, method="pickup")
    services.confirm_order(order, by=staff)
    services.pack_order(order, by=staff)

    with pytest.raises(OrderActionError) as e:
        services.ship_order(order, by=staff, tracking_number="X")
    assert e.value.code == "pickup_order"

    services.deliver_order(order, by=staff, note="Preuzeto u radnji")
    order = services.mark_paid(order, by=staff, note="Plaćeno gotovinom")
    assert (order.status, order.payment_status) == ("delivered", "paid")
    assert not order.shipments.exists()


def test_delivery_order_cannot_skip_shipping(shop, staff):
    order = place(shop)
    services.confirm_order(order, by=staff)
    services.pack_order(order, by=staff)
    with pytest.raises(OrderActionError):
        services.deliver_order(order, by=staff)


# --- Notes and edits ------------------------------------------------------------------------------

def test_internal_note(shop, staff):
    order = place(shop)
    services.add_note(order, by=staff, note="Kupac traži isporuku posle 17h")
    note = order.events.get(type="note")
    assert (note.note, note.created_by) == ("Kupac traži isporuku posle 17h", staff)


@pytest.mark.parametrize("note", ["", "   "])
def test_empty_note_is_refused(shop, staff, note):
    """The API refuses a blank note too; this is the service's own check for other callers."""
    order = place(shop)
    with pytest.raises(OrderActionError) as e:
        services.add_note(order, by=staff, note=note)
    assert e.value.code == "empty_note"
    assert not order.events.filter(type="note").exists()


def test_edit_that_changes_nothing_leaves_no_trace(shop, staff):
    order = place(shop)
    services.update_order_details(order, by=staff, phone=order.phone, shipping_address=order.shipping_address)
    assert not order.events.filter(type="note").exists()


@pytest.mark.parametrize("number", ["", "   "])
def test_receipt_number_must_not_be_empty(shop, staff, number):
    order = place(shop)
    services.confirm_order(order, by=staff)
    services.pack_order(order, by=staff, fiscal_receipt_number="FR-1")
    with pytest.raises(OrderActionError) as e:
        services.set_fiscal_receipt(order, by=staff, fiscal_receipt_number=number)
    assert e.value.code == "receipt_required"
    order.refresh_from_db()
    assert order.fiscal_receipt_number == "FR-1"


def test_same_receipt_number_again_adds_no_timeline_entry(shop, staff):
    order = place(shop)
    services.confirm_order(order, by=staff)
    services.pack_order(order, by=staff, fiscal_receipt_number="FR-1")

    services.set_fiscal_receipt(order, by=staff, fiscal_receipt_number=" FR-1 ")   # same, typed with spaces

    assert order.events.filter(type="note", note__startswith="Fiskalni račun").count() == 1


def test_edit_details_before_packing(shop, staff):
    order = place(shop)
    new_address = {**ADDRESS, "line1": "Bulevar oslobođenja 10"}

    order = services.update_order_details(order, by=staff, phone="+381641112233",
                                          shipping_address=new_address, customer_note=order.customer_note)

    order.refresh_from_db()
    assert order.phone == "+381641112233"
    assert order.shipping_address["line1"] == "Bulevar oslobođenja 10"
    assert order.events.get(type="note").note == "Izmenjeno: telefon, adresa za dostavu"   # unchanged note not listed


def test_no_edits_after_packing(shop, staff):
    order = place(shop)
    services.confirm_order(order, by=staff)
    services.pack_order(order, by=staff)
    with pytest.raises(OrderActionError) as e:
        services.update_order_details(order, by=staff, phone="+381641112233")
    assert e.value.code == "not_editable"


def test_pickup_order_cannot_get_a_delivery_address(shop, staff):
    order = place(shop, method="pickup")
    with pytest.raises(OrderActionError) as e:
        services.update_order_details(order, by=staff, shipping_address=ADDRESS)
    assert e.value.code == "pickup_order"