from django.db import transaction

from .inventory import receive_stock
from .models import Inventory, Product, ProductVariant


@transaction.atomic
def add_variant(product, *, sku, price, compare_at_price=None, attributes=None,
                weight_grams=None, is_active=True, stock=0, user=None):
    """Create one variant with its inventory row and, optionally, starting stock (logged as received)."""
    variant = ProductVariant.objects.create(
        product=product, sku=sku, price=price, compare_at_price=compare_at_price,
        attributes=attributes or {}, weight_grams=weight_grams, is_active=is_active,
    )
    Inventory.objects.create(variant=variant)
    if stock > 0:
        receive_stock(variant, stock, user=user, note="Početno stanje")
    return variant


@transaction.atomic
def create_product(*, name, slug, variants, category=None, description="",
                   status=Product.Status.DRAFT, attributes=None, meta_title="",
                   meta_description="", user=None):
    """Create a product with its variants, an inventory row for each, and initial stock."""
    if not variants:
        raise ValueError("A product needs at least one variant.")

    skus = [v["sku"] for v in variants]
    if len(skus) != len(set(skus)):
        raise ValueError("Duplicate SKU in variants.")

    product = Product.objects.create(
        category=category, name=name, slug=slug, description=description,
        status=status, attributes=attributes or {},
        meta_title=meta_title, meta_description=meta_description,
    )
    for v in variants:
        add_variant(product, user=user, **v)
    return product