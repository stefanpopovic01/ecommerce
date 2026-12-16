"""
Staff image management: /api/staff/images/

Cloudinary is never called for real: the signature is checked against the library's own
signing function, and deleting files is replaced by a fake that records what it was asked.
"""
from decimal import Decimal

import cloudinary
import cloudinary.uploader
import cloudinary.utils
import pytest
from django.contrib.auth.models import Permission
from rest_framework.test import APIClient

from catalog.models import Product, ProductImage
from catalog.services import create_product

pytestmark = pytest.mark.django_db

URL = "/api/staff/images/"


def detail(image):
    return f"{URL}{image.pk}/"


@pytest.fixture(autouse=True)
def fake_cloudinary(monkeypatch):
    cloudinary.config(cloud_name="test-cloud", api_key="test-key", api_secret="test-secret")
    deleted = []
    monkeypatch.setattr(cloudinary.uploader, "destroy", lambda public_id: deleted.append(public_id))
    return deleted


@pytest.fixture
def staff_with(make_user, client_for):
    counter = iter(range(1000))

    def _make(*codenames):
        user = make_user(email=f"staff{next(counter)}@example.com", is_staff=True)
        user.user_permissions.set(
            Permission.objects.filter(content_type__app_label="catalog", codename__in=codenames)
        )
        return client_for(user)
    return _make


@pytest.fixture
def editor(staff_with):
    return staff_with("view_productimage", "add_productimage", "change_productimage", "delete_productimage")


@pytest.fixture
def product():
    return create_product(
        name="Majica", slug="majica", status=Product.Status.ACTIVE,
        variants=[{"sku": "MAJ-CRN", "price": Decimal("1990.00"), "attributes": {"color": "crna"}, "stock": 5},
                  {"sku": "MAJ-BEL", "price": Decimal("1990.00"), "attributes": {"color": "bela"}, "stock": 5}],
    )


@pytest.fixture
def gallery(product):
    return [ProductImage.objects.create(product=product, image=f"products/img-{i}", sort_order=i)
            for i in range(3)]


def attach(product, **overrides):
    data = {"product": str(product.pk), "public_id": "products/new-photo", "alt_text": "Prednja strana"}
    data.update(overrides)
    return data


# --- Upload signature -------------------------------------------------------

def test_upload_signature_is_valid_and_never_contains_the_secret(editor):
    response = editor.post(f"{URL}upload-signature/")

    assert response.status_code == 200
    data = response.data
    assert data["upload_url"] == "https://api.cloudinary.com/v1_1/test-cloud/image/upload"
    assert data["api_key"] == "test-key"
    assert data["folder"] == "products"
    assert data["allowed_formats"] == "jpg,png,webp"                    # no SVG, PDF, PSD...
    expected = cloudinary.utils.api_sign_request(
        {"timestamp": data["timestamp"], "folder": "products", "allowed_formats": "jpg,png,webp"}, "test-secret"
    )
    assert data["signature"] == expected
    assert "test-secret" not in str(data)


def test_upload_signature_needs_add_permission(staff_with, client_for, customer):
    assert staff_with("view_productimage").post(f"{URL}upload-signature/").status_code == 403
    assert client_for(customer).post(f"{URL}upload-signature/").status_code == 403
    assert APIClient().post(f"{URL}upload-signature/").status_code == 401


# --- Attach -----------------------------------------------------------------

def test_attach_image_goes_to_end_of_gallery(editor, product, gallery):
    response = editor.post(URL, attach(product), format="json")

    assert response.status_code == 201, response.data
    assert response.data["public_id"] == "products/new-photo"
    assert response.data["sort_order"] == 3
    assert response.data["variant"] is None


def test_first_image_gets_position_zero(editor, product):
    assert editor.post(URL, attach(product), format="json").data["sort_order"] == 0


def test_attach_to_a_variant(editor, product):
    black = product.variants.get(sku="MAJ-CRN")
    response = editor.post(URL, attach(product, variant=str(black.pk)), format="json")
    assert response.status_code == 201
    assert response.data["variant"] == black.pk


def test_attach_with_variant_of_another_product_is_400(editor, product):
    other = create_product(name="Druga", slug="druga", variants=[{"sku": "D-1", "price": Decimal("1.00")}])
    response = editor.post(URL, attach(product, variant=str(other.variants.get().pk)), format="json")
    assert response.status_code == 400
    assert "variant" in response.data


def test_attach_outside_products_folder_is_400(editor, product):
    response = editor.post(URL, attach(product, public_id="somewhere-else/photo"), format="json")
    assert response.status_code == 400
    assert "public_id" in response.data


def test_attached_image_shows_in_the_shop(editor, product):
    editor.post(URL, attach(product, sort_order=0), format="json")
    images = APIClient().get("/api/products/majica/").data["images"]
    assert [i["public_id"] for i in images] == ["products/new-photo"]


def test_view_only_staff_cannot_attach(staff_with, product):
    assert staff_with("view_productimage").post(URL, attach(product), format="json").status_code == 403


# --- Edit -------------------------------------------------------------------

def test_edit_alt_text_and_variant(editor, product, gallery):
    white = product.variants.get(sku="MAJ-BEL")
    response = editor.patch(detail(gallery[1]), {"alt_text": "Bela, leđa", "variant": str(white.pk)},
                            format="json")

    assert response.status_code == 200
    gallery[1].refresh_from_db()
    assert (gallery[1].alt_text, gallery[1].variant) == ("Bela, leđa", white)


def test_edit_cannot_swap_file_or_product(editor, product, gallery):
    other = create_product(name="Druga", slug="druga", variants=[{"sku": "D-1", "price": Decimal("1.00")}])
    editor.patch(detail(gallery[0]), {"public_id": "products/hacked", "product": str(other.pk)}, format="json")
    gallery[0].refresh_from_db()
    assert gallery[0].image.public_id == "products/img-0"
    assert gallery[0].product == product


def test_edit_variant_of_another_product_is_400(editor, product, gallery):
    other = create_product(name="Druga", slug="druga", variants=[{"sku": "D-1", "price": Decimal("1.00")}])
    response = editor.patch(detail(gallery[0]), {"variant": str(other.variants.get().pk)}, format="json")
    assert response.status_code == 400


# --- Reorder ----------------------------------------------------------------

def test_reorder_gallery_changes_main_image(editor, product, gallery):
    new_order = [str(gallery[2].pk), str(gallery[0].pk), str(gallery[1].pk)]
    response = editor.post(f"{URL}reorder/", {"product": str(product.pk), "image_ids": new_order},
                           format="json")

    assert response.status_code == 200
    assert [i["public_id"] for i in response.data] == ["products/img-2", "products/img-0", "products/img-1"]
    main = APIClient().get("/api/products/").data["results"][0]["image"]["public_id"]
    assert main == "products/img-2"


@pytest.mark.parametrize("make_ids", [
    lambda g: [g[0], g[1]],                 # one missing
    lambda g: [g[0], g[1], g[2], g[2]],     # duplicate
])
def test_reorder_must_send_every_image_once(editor, product, gallery, make_ids):
    ids = [str(img.pk) for img in make_ids(gallery)]
    response = editor.post(f"{URL}reorder/", {"product": str(product.pk), "image_ids": ids}, format="json")
    assert response.status_code == 400


def test_reorder_rejects_image_of_another_product(editor, product, gallery):
    other = create_product(name="Druga", slug="druga", variants=[{"sku": "D-1", "price": Decimal("1.00")}])
    foreign = ProductImage.objects.create(product=other, image="products/foreign")
    ids = [str(gallery[0].pk), str(gallery[1].pk), str(foreign.pk)]
    response = editor.post(f"{URL}reorder/", {"product": str(product.pk), "image_ids": ids}, format="json")
    assert response.status_code == 400


def test_reorder_needs_change_permission(staff_with, product, gallery):
    client = staff_with("view_productimage", "add_productimage")
    ids = [str(img.pk) for img in gallery]
    assert client.post(f"{URL}reorder/", {"product": str(product.pk), "image_ids": ids},
                       format="json").status_code == 403


# --- Delete -----------------------------------------------------------------

def test_delete_removes_row_and_cloudinary_file(editor, gallery, fake_cloudinary,
                                                 django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        response = editor.delete(detail(gallery[0]))

    assert response.status_code == 204
    assert not ProductImage.objects.filter(pk=gallery[0].pk).exists()
    assert fake_cloudinary == ["products/img-0"]


def test_cloudinary_failure_does_not_undo_delete(editor, gallery, monkeypatch,
                                                 django_capture_on_commit_callbacks):
    def broken(public_id):
        raise RuntimeError("Cloudinary is down")
    monkeypatch.setattr(cloudinary.uploader, "destroy", broken)

    with django_capture_on_commit_callbacks(execute=True):
        response = editor.delete(detail(gallery[0]))

    assert response.status_code == 204
    assert not ProductImage.objects.filter(pk=gallery[0].pk).exists()


def test_delete_needs_delete_permission(staff_with, gallery):
    client = staff_with("view_productimage", "change_productimage")
    assert client.delete(detail(gallery[0])).status_code == 403

# --- Photo limit ------------------------------------------------------------

def fill_gallery(product, count):
    for i in range(count):
        ProductImage.objects.create(product=product, image=f"products/fill-{product.slug}-{i}", sort_order=i)


def test_tenth_image_can_be_attached(editor, product):
    fill_gallery(product, ProductImage.MAX_PER_PRODUCT - 1)

    response = editor.post(URL, attach(product), format="json")

    assert response.status_code == 201
    assert product.images.count() == ProductImage.MAX_PER_PRODUCT


def test_eleventh_image_is_refused(editor, product):
    fill_gallery(product, ProductImage.MAX_PER_PRODUCT)

    response = editor.post(URL, attach(product), format="json")

    assert response.status_code == 400
    assert "at most 10 images" in response.data["product"][0]
    assert product.images.count() == ProductImage.MAX_PER_PRODUCT


def test_limit_counts_each_product_separately(editor, product):
    other = create_product(name="Duks", slug="duks", status=Product.Status.ACTIVE,
                           variants=[{"sku": "DUKS-M", "price": Decimal("4490.00"), "stock": 1}])
    fill_gallery(other, ProductImage.MAX_PER_PRODUCT)

    response = editor.post(URL, attach(product), format="json")

    assert response.status_code == 201


def test_admin_refuses_a_save_over_the_limit(rf, admin_user):
    from django.contrib.admin.sites import site

    from catalog.admin import ProductImageInline

    request = rf.get("/")
    request.user = admin_user  # the admin checks the user's permissions to build the form
    formset = ProductImageInline(Product, site).get_formset(request)

    # max_num alone only hides the "add another" row; validate_max makes saving fail.
    assert formset.max_num == ProductImage.MAX_PER_PRODUCT
    assert formset.validate_max is True
