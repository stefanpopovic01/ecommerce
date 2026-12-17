"""
Order emails, same style as the account emails: plain text, send_mail, DEFAULT_FROM_EMAIL.

Never call these directly from a service: always through transaction.on_commit(..., robust=True),
so a rolled-back order sends nothing and a mail server failure never breaks an order.
"""
from django.conf import settings
from django.core.mail import send_mail

from . import services     # the module, not the function: services imports this file too


def rsd(amount):
    """4430 -> "4.430,00 RSD", the way prices are written in Serbia."""
    text = f"{amount:,.2f}"                                  # "4,430.00"
    return text.replace(",", " ").replace(".", ",").replace(" ", ".") + " RSD"


# The storefront's pages for one order, in Serbian like every storefront address.
# core/privacy.py redacts the token after GUEST_ORDER_PATH: change both together.
GUEST_ORDER_PATH = "/porudzbina"
CUSTOMER_ORDERS_PATH = "/nalog/porudzbine"


def order_link(order):
    if order.user_id is None:
        # The token goes after #: a browser never sends the fragment to any server and never
        # puts it in a Referer, so it stays out of the frontend host's logs and analytics.
        # The page reads it from location.hash and sends it in the X-Order-Token header.
        return f"{settings.FRONTEND_URL}{GUEST_ORDER_PATH}#{services.make_guest_token(order)}"
    return f"{settings.FRONTEND_URL}{CUSTOMER_ORDERS_PATH}/{order.order_number}"


def _greeting(order):
    name = (order.shipping_address or order.billing_address).get("full_name", "")
    return f"Zdravo {name.split()[0]}," if name else "Zdravo,"


def _items(order):
    lines = []
    for item in order.items.all():
        options = ", ".join(str(v) for v in item.variant_attributes.values())
        label = f"{item.product_name} ({options})" if options else item.product_name
        lines.append(f"  {item.quantity} × {label} — {rsd(item.line_total)}")
    return "\n".join(lines)


def _address(address):
    parts = [address.get("full_name", ""), address.get("line1", ""), address.get("line2", ""),
             f"{address.get('postal_code', '')} {address.get('city', '')}".strip()]
    return "\n".join(f"  {p}" for p in parts if p)


def _discount_line(order):
    if order.discount_total:
        return f"  Popust ({order.discount_code}): -{rsd(order.discount_total)}\n"
    if order.discount_code:                                  # free shipping code: shown on the shipping line
        return f"  Kod {order.discount_code}: besplatna dostava\n"
    return ""


def send_order_confirmation(order):
    if order.shipping_address:
        delivery = f"Dostava ({order.shipping_method_name}) na adresu:\n{_address(order.shipping_address)}"
    else:
        delivery = f"{order.shipping_method_name}. Javićemo Vam kada porudžbina bude spremna za preuzimanje."

    send_mail(
        subject=f"Porudžbina {order.order_number} je primljena",
        message=(
            f"{_greeting(order)}\n\n"
            f"Hvala na porudžbini! Broj porudžbine: {order.order_number}\n\n"
            f"{_items(order)}\n\n"
            f"  Međuzbir: {rsd(order.subtotal)}\n"
            f"{_discount_line(order)}"
            f"  Dostava: {rsd(order.shipping_total)}\n"
            f"  Ukupno: {rsd(order.grand_total)} (PDV uključen: {rsd(order.tax_total)})\n\n"
            f"Plaćanje: pouzećem, pri preuzimanju.\n"
            f"{delivery}\n\n"
            f"Status porudžbine možete pratiti ovde:\n{order_link(order)}\n\n"
            f"Za izmene ili otkazivanje odgovorite na ovaj mejl ili nas pozovite."
        ),
        from_email=None,
        recipient_list=[order.email],
    )


def send_order_shipped(order, shipment):
    cash = (f"Kuriru pripremite {rsd(shipment.cod_amount)} za plaćanje pouzećem.\n\n"
            if shipment.cod_amount else "")
    send_mail(
        subject=f"Porudžbina {order.order_number} je poslata",
        message=(
            f"{_greeting(order)}\n\n"
            f"Vaša porudžbina {order.order_number} je predata kurirskoj službi.\n"
            f"Broj pošiljke: {shipment.tracking_number}\n\n"
            f"{cash}"
            f"Detalji porudžbine:\n{order_link(order)}"
        ),
        from_email=None,
        recipient_list=[order.email],
    )


def send_order_cancelled(order):
    send_mail(
        subject=f"Porudžbina {order.order_number} je otkazana",
        message=(
            f"{_greeting(order)}\n\n"
            f"Vaša porudžbina {order.order_number} je otkazana.\n\n"
            f"Ako niste tražili otkazivanje ili imate pitanja, odgovorite na ovaj mejl."
        ),
        from_email=None,
        recipient_list=[order.email],
    )