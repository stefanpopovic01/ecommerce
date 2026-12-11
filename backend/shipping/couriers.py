"""
Couriers behind one interface.

The rest of the app never talks to a courier directly: it asks get_provider(code)
and calls the methods below. Each real courier (D Express, AKS, Post Express...)
becomes one class implementing them, registered in PROVIDERS. Which ones a shop
uses is set per deployment (API keys in that client's environment variables).

"manual" works with any courier in the world: staff create the shipment on the
courier's own website and type the tracking number into the dashboard.
"""
from dataclasses import dataclass


class CourierError(Exception):
    """The courier refused or failed. The message is safe to show to staff."""


@dataclass
class ShipmentResult:
    tracking_number: str
    label_url: str = ""
    raw: dict | None = None  # the courier's full response, kept for debugging


class CourierProvider:
    code = ""
    name = ""
    # False: staff type the tracking number themselves; True: create_shipment gets it from the courier
    automatic = False

    def create_shipment(self, shipment, tracking_number="") -> ShipmentResult:
        raise NotImplementedError

    def get_label(self, shipment) -> bytes | None:
        """PDF of the shipping label, or None if the courier doesn't provide one through us."""
        return None

    def track(self, shipment) -> str | None:
        """Our own shipment status for this shipment, or None if we can't ask the courier."""
        return None

    def cancel(self, shipment) -> None:
        """Tell the courier the shipment is off. Manual: nothing to tell."""


class ManualProvider(CourierProvider):
    code = "manual"
    name = "Ručno (unos broja pošiljke)"

    def create_shipment(self, shipment, tracking_number="") -> ShipmentResult:
        if not tracking_number.strip():
            raise CourierError("Enter the tracking number from the courier.")
        return ShipmentResult(tracking_number=tracking_number.strip())


PROVIDERS = {p.code: p for p in [ManualProvider]}


def courier_choices():
    return [(code, provider.name) for code, provider in PROVIDERS.items()]


def get_provider(code) -> CourierProvider:
    try:
        return PROVIDERS[code]()
    except KeyError:
        raise CourierError(f"Unknown courier '{code}'.") from None