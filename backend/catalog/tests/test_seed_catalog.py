"""
manage.py seed_catalog: fills an empty shop once, never touches a shop that has products,
and only deletes (--reset) with DEBUG on.

Cloudinary is never called: uploads are replaced by a fake that records the URLs.
"""
from io import StringIO

import cloudinary.uploader
import pytest
from django.core.management import CommandError, call_command
from rest_framework.test import APIClient

from catalog import seed_data
from catalog.models import Category, Collection, Product, ProductImage, ProductVariant
from shipping.models import ShippingMethod

pytestmark = pytest.mark.django_db

PHOTO_COUNT = sum(len(p["images"]) for p in seed_data.PRODUCTS)


@pytest.fixture(autouse=True)
def uploads(monkeypatch):
    """Fake upload: answers like Cloudinary would, with the folder and fixed public_id."""
    calls = []

    def fake_upload(url, *, folder, public_id, **options):
        calls.append({"url": url, "public_id": public_id, **options})
        return {"public_id": f"{folder}/{public_id}"}

    monkeypatch.setattr(cloudinary.uploader, "upload", fake_upload)
    return calls


def seed(*args):
    out = StringIO()
    call_command("seed_catalog", *args, stdout=out)
    return out.getvalue()


def test_seeds_an_empty_shop(uploads):
    seed()

    assert Product.objects.count() == len(seed_data.PRODUCTS)
    assert ProductImage.objects.count() == PHOTO_COUNT
    assert len(uploads) == PHOTO_COUNT + len(seed_data.CATEGORY_IMAGES)
    assert Collection.objects.count() == len(seed_data.COLLECTIONS)
    assert list(Collection.objects.filter(show_on_home=True).values_list("slug", flat=True)) == ["najprodavanije"]

    # The top-level categories have a picture for the homepage tiles; subcategories don't.
    with_image = {c.slug: c.image.public_id for c in Category.objects.all() if c.image}
    assert with_image == {
        "nega-lica": "products/seed-pexels-8101533",
        "nega-tela": "products/seed-pexels-8101520",
        "setovi": "products/seed-pexels-8101148",
    }
    assert ShippingMethod.objects.count() == 2

    serum = Product.objects.get(slug="hijaluronski-serum")
    assert serum.category.slug == "serumi-i-ulja"
    assert serum.category.parent.slug == "nega-lica"
    assert [v.attributes for v in serum.variants.order_by("price")] == [{"Zapremina": "30 ml"}, {"Zapremina": "50 ml"}]
    assert [str(i.image) for i in serum.images.all()] == ["products/seed-pexels-8101511", "products/seed-pexels-8101523"]

    # Stock goes in through the inventory service, so each variant starts with its history.
    variant = ProductVariant.objects.get(sku="HS-30")
    assert variant.inventory.quantity == 24
    assert variant.stock_movements.count() == 1


def test_uploads_reuse_the_same_file_on_every_run(uploads):
    """Fixed public_id + overwrite=False: a second seed doesn't fill Cloudinary with copies."""
    seed()

    first = uploads[0]
    assert first["url"] == seed_data.PRODUCTS[0]["images"][0][1]
    assert first["public_id"] == "seed-" + seed_data.PRODUCTS[0]["images"][0][0]
    assert first["overwrite"] is False
    assert first["unique_filename"] is False


def test_draft_product_stays_out_of_the_shop():
    seed()

    slugs = [p["slug"] for p in APIClient().get("/api/products/", {"page_size": 100}).json()["results"]]

    assert "fluid-spf-50" not in slugs
    assert len(slugs) == len(seed_data.PRODUCTS) - 1


def test_second_run_adds_nothing(uploads):
    seed()
    uploads.clear()

    out = seed()

    assert "already has products" in out
    assert Product.objects.count() == len(seed_data.PRODUCTS)
    assert uploads == []


def test_refuses_any_shop_that_has_products(uploads):
    """Not just a shop seeded before: one real product is enough to stop it."""
    Product.objects.create(name="Pravi proizvod", slug="pravi-proizvod")

    out = seed()

    assert "already has products" in out
    assert Product.objects.count() == 1
    assert Category.objects.count() == 0
    assert uploads == []


def test_failed_upload_adds_nothing(monkeypatch):
    def broken(*args, **kwargs):
        raise OSError("network down")

    monkeypatch.setattr(cloudinary.uploader, "upload", broken)

    with pytest.raises(CommandError, match="nothing was added"):
        seed()

    assert Product.objects.count() == 0
    assert Category.objects.count() == 0
    assert ShippingMethod.objects.count() == 0


def test_failed_upload_during_reset_keeps_the_old_catalog(settings, monkeypatch):
    """Photos upload before anything is deleted, so a network error can't leave an empty shop."""
    settings.DEBUG = True
    Product.objects.create(name="Stari proizvod", slug="stari-proizvod")

    def broken(*args, **kwargs):
        raise OSError("network down")

    monkeypatch.setattr(cloudinary.uploader, "upload", broken)

    with pytest.raises(CommandError):
        seed("--reset")

    assert Product.objects.filter(slug="stari-proizvod").exists()


def test_reset_refused_without_debug(settings):
    settings.DEBUG = False
    Product.objects.create(name="Pravi proizvod", slug="pravi-proizvod")

    with pytest.raises(CommandError, match="DEBUG=False"):
        seed("--reset")

    assert Product.objects.filter(slug="pravi-proizvod").exists()


def test_reset_replaces_the_catalog_in_development(settings):
    settings.DEBUG = True
    seed()
    Product.objects.create(name="Stari proizvod", slug="stari-proizvod")

    seed("--reset")

    assert not Product.objects.filter(slug="stari-proizvod").exists()
    assert Product.objects.count() == len(seed_data.PRODUCTS)
    assert ShippingMethod.objects.count() == 2  # kept, not duplicated
