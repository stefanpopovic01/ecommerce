"""
Concurrency: several photos attached to the same product at the same moment, close to
the limit. How these tests work (threads, Barrier, real commits): see
test_inventory_concurrency.py. Like those, they only mean something on PostgreSQL.
"""
from decimal import Decimal

import pytest

from catalog.models import Product, ProductImage
from catalog.services import create_product
from catalog.staff_serializers import StaffImageSerializer
from catalog.tests.test_inventory_concurrency import run_at_once

pytestmark = pytest.mark.django_db(transaction=True)


def try_attach(product, number):
    """One staff member attaching one photo: True if saved, False if refused."""
    def _attempt():
        serializer = StaffImageSerializer(data={"product": product.pk, "public_id": f"products/new-{number}"})
        serializer.is_valid(raise_exception=True)
        try:
            serializer.save()
            return True
        except Exception as exc:
            if "at most" in str(exc):
                return False
            raise
    return _attempt


def test_limit_holds_when_photos_are_attached_at_once():
    """8 photos, 5 attached at the same moment: exactly 2 get in, never more than 10."""
    product = create_product(name="Serum", slug="serum", status=Product.Status.ACTIVE,
                             variants=[{"sku": "S-30", "price": Decimal("2690.00"), "stock": 1}])
    for i in range(8):
        ProductImage.objects.create(product=product, image=f"products/old-{i}", sort_order=i)

    results, errors = run_at_once([try_attach(product, n) for n in range(5)])

    assert errors == []
    assert results.count(True) == 2
    assert results.count(False) == 3
    assert product.images.count() == ProductImage.MAX_PER_PRODUCT
    # The lock also keeps positions apart: each new photo went after the one before.
    positions = list(product.images.values_list("sort_order", flat=True))
    assert sorted(positions) == list(range(10))
