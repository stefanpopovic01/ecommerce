"""
The frontends' types are generated from the OpenAPI schema, so a wrong enum there is a
wrong type in the dashboard. Two models have a "payment status": they must not share one.
"""
from drf_spectacular.generators import SchemaGenerator

from orders.models import Order, Payment


def enum_of(schema, component, field):
    ref = schema["components"]["schemas"][component]["properties"][field]["$ref"]
    return schema["components"]["schemas"][ref.rsplit("/", 1)[1]]["enum"]


def test_order_and_payment_statuses_are_separate_enums():
    schema = SchemaGenerator().get_schema(request=None, public=True)
    assert enum_of(schema, "StaffOrderDetail", "payment_status") == Order.PaymentStatus.values
    assert enum_of(schema, "Payment", "status") == Payment.Status.values
