"""
Staff category management: /api/staff/categories/
"""
from decimal import Decimal

import pytest
from django.contrib.auth.models import Permission

from catalog.models import Category, Product
from catalog.services import create_product

pytestmark = pytest.mark.django_db

URL = "/api/staff/categories/"


def detail(category):
    return f"{URL}{category.pk}/"


@pytest.fixture
def staff_with(make_user, client_for):
    """staff_with("view_category", "change_category") -> client logged in as staff with those catalog permissions."""
    counter = iter(range(1000))

    def _make(*codenames):
        user = make_user(email=f"staff{next(counter)}@example.com", is_staff=True)
        user.user_permissions.set(
            Permission.objects.filter(content_type__app_label="catalog", codename__in=codenames)
        )
        return client_for(user)
    return _make


@pytest.fixture
def manager(staff_with):
    return staff_with("view_category", "add_category", "change_category", "delete_category")


@pytest.fixture
def tree():
    men = Category.objects.create(name="Muškarci", slug="muskarci", sort_order=0)
    shirts = Category.objects.create(name="Majice", slug="muske-majice", parent=men)
    shoes = Category.objects.create(name="Patike", slug="muske-patike", parent=men)
    women = Category.objects.create(name="Žene", slug="zene", sort_order=10)
    return {"men": men, "shirts": shirts, "shoes": shoes, "women": women}


# --- Permissions ------------------------------------------------------------

def test_customer_is_refused(client_for, customer, tree):
    assert client_for(customer).get(URL).status_code == 403


def test_staff_without_permission_is_refused(staff_with, tree):
    assert staff_with().get(URL).status_code == 403


def test_view_permission_allows_reading_only(staff_with, tree):
    client = staff_with("view_category")
    assert client.get(URL).status_code == 200
    assert client.post(URL, {"name": "Nova", "slug": "nova"}, format="json").status_code == 403
    assert client.patch(detail(tree["men"]), {"name": "X"}, format="json").status_code == 403
    assert client.delete(detail(tree["women"])).status_code == 403


def test_put_is_not_allowed(manager, tree):
    assert manager.put(detail(tree["men"]), {"name": "X", "slug": "x"}, format="json").status_code == 405


# --- List -----------------------------------------------------------------

def test_list_is_flat_unpaginated_with_parent_and_product_count(manager, tree):
    create_product(name="Majica", slug="majica", category=tree["shirts"], status=Product.Status.DRAFT,
                   variants=[{"sku": "M-1", "price": Decimal("100.00")}])

    response = manager.get(URL)

    assert response.status_code == 200
    assert isinstance(response.data, list)                     # no pagination wrapper
    by_slug = {c["slug"]: c for c in response.data}
    assert set(by_slug) == {"muskarci", "muske-majice", "muske-patike", "zene"}
    assert by_slug["muske-majice"]["parent"] == tree["men"].pk
    assert by_slug["muske-majice"]["product_count"] == 1       # drafts count too: staff see everything
    assert by_slug["muskarci"]["parent"] is None


def test_list_query_count(manager, tree, django_assert_num_queries):
    # 3 fixed queries on every staff request (user from the JWT, user permissions, group permissions)
    # + 1 for all categories with their product counts
    with django_assert_num_queries(4):
        manager.get(URL)


# --- Create ---------------------------------------------------------------

def test_create_subcategory(manager, tree):
    response = manager.post(URL, {"name": "Duksevi", "slug": "muski-duksevi", "parent": str(tree["men"].pk)},
                            format="json")

    assert response.status_code == 201, response.data
    assert response.data["product_count"] == 0
    assert Category.objects.get(slug="muski-duksevi").parent == tree["men"]


def test_create_duplicate_slug_is_400(manager, tree):
    response = manager.post(URL, {"name": "Nešto", "slug": "muskarci"}, format="json")
    assert response.status_code == 400
    assert "slug" in response.data


def test_create_duplicate_name_same_parent_any_case_is_400(manager, tree):
    response = manager.post(URL, {"name": "MAJICE", "slug": "majice-2", "parent": str(tree["men"].pk)},
                            format="json")
    assert response.status_code == 400
    assert "name" in response.data


def test_same_name_under_different_parent_is_fine(manager, tree):
    response = manager.post(URL, {"name": "Majice", "slug": "zenske-majice", "parent": str(tree["women"].pk)},
                            format="json")
    assert response.status_code == 201


def test_duplicate_top_level_name_is_400(manager, tree):
    response = manager.post(URL, {"name": "žene", "slug": "zene-2"}, format="json")
    assert response.status_code == 400


def test_invalid_slug_is_400(manager, tree):
    response = manager.post(URL, {"name": "Kape", "slug": "kape i šeširi"}, format="json")
    assert response.status_code == 400
    assert "slug" in response.data


# --- Update / move ----------------------------------------------------------

def test_rename_and_reorder(manager, tree):
    response = manager.patch(detail(tree["shoes"]), {"name": "Obuća", "sort_order": 5}, format="json")
    assert response.status_code == 200
    tree["shoes"].refresh_from_db()
    assert (tree["shoes"].name, tree["shoes"].sort_order) == ("Obuća", 5)


def test_patch_without_name_keeps_unique_check_working(manager, tree):
    """Only sort_order sent: the name check must use the current name, not crash."""
    assert manager.patch(detail(tree["shirts"]), {"sort_order": 3}, format="json").status_code == 200


def test_move_to_another_parent(manager, tree):
    response = manager.patch(detail(tree["shoes"]), {"parent": str(tree["women"].pk)}, format="json")
    assert response.status_code == 200
    tree["shoes"].refresh_from_db()
    assert tree["shoes"].parent == tree["women"]


def test_move_to_top_level(manager, tree):
    response = manager.patch(detail(tree["shoes"]), {"parent": None}, format="json")
    assert response.status_code == 200
    tree["shoes"].refresh_from_db()
    assert tree["shoes"].parent is None


def test_cannot_be_own_parent(manager, tree):
    response = manager.patch(detail(tree["men"]), {"parent": str(tree["men"].pk)}, format="json")
    assert response.status_code == 400
    assert "parent" in response.data


def test_cannot_move_under_own_descendant(manager, tree):
    response = manager.patch(detail(tree["men"]), {"parent": str(tree["shirts"].pk)}, format="json")
    assert response.status_code == 400
    tree["men"].refresh_from_db()
    assert tree["men"].parent is None


def test_move_into_parent_with_same_named_child_is_400(manager, tree):
    Category.objects.create(name="Patike", slug="zenske-patike", parent=tree["women"])
    response = manager.patch(detail(tree["shoes"]), {"parent": str(tree["women"].pk)}, format="json")
    assert response.status_code == 400


# --- Delete ---------------------------------------------------------------

def test_set_and_remove_picture(manager, tree):
    response = manager.patch(detail(tree["men"]), {"image": "products/muskarci"}, format="json")
    assert response.status_code == 200
    assert response.data["image"] == "products/muskarci"

    response = manager.patch(detail(tree["men"]), {"image": None}, format="json")
    assert response.status_code == 200
    assert response.data["image"] is None
    tree["men"].refresh_from_db()
    assert not tree["men"].image


def test_picture_from_outside_our_upload_folder_is_400(manager, tree):
    response = manager.patch(detail(tree["men"]), {"image": "someone-else/photo"}, format="json")
    assert response.status_code == 400
    assert "image" in response.data


def test_delete_empty_category(manager, tree):
    assert manager.delete(detail(tree["women"])).status_code == 204
    assert not Category.objects.filter(slug="zene").exists()


def test_delete_with_subcategories_is_refused(manager, tree):
    response = manager.delete(detail(tree["men"]))
    assert response.status_code == 400
    assert Category.objects.filter(slug="muskarci").exists()


def test_delete_with_products_is_refused(manager, tree):
    create_product(name="Majica", slug="majica", category=tree["shirts"],
                   variants=[{"sku": "M-1", "price": Decimal("100.00")}])
    response = manager.delete(detail(tree["shirts"]))
    assert response.status_code == 400
    assert Product.objects.get(slug="majica").category == tree["shirts"]

# --- Reordering -------------------------------------------------------------

REORDER = f"{URL}reorder/"


def order_of(*categories):
    for category in categories:
        category.refresh_from_db()
    return [category.sort_order for category in categories]


def test_reorder_needs_change_permission(staff_with, tree):
    viewer = staff_with("view_category", "add_category")
    body = {"parent": str(tree["men"].pk), "category_ids": [str(tree["shoes"].pk), str(tree["shirts"].pk)]}
    assert viewer.post(REORDER, body, format="json").status_code == 403


def test_reorder_subcategories(manager, tree):
    body = {"parent": str(tree["men"].pk), "category_ids": [str(tree["shoes"].pk), str(tree["shirts"].pk)]}
    response = manager.post(REORDER, body, format="json")
    assert response.status_code == 200
    assert order_of(tree["shoes"], tree["shirts"]) == [0, 1]
    # The answer is the whole list in the new order, like GET.
    names = [category["name"] for category in response.data]
    assert names.index("Patike") < names.index("Majice")
    assert len(names) == 4


def test_reorder_top_level_with_equal_numbers(manager, tree):
    # Two categories with the same number: swapping numbers would do nothing; reorder renumbers.
    Category.objects.filter(pk=tree["women"].pk).update(sort_order=0)
    body = {"parent": None, "category_ids": [str(tree["women"].pk), str(tree["men"].pk)]}
    assert manager.post(REORDER, body, format="json").status_code == 200
    assert order_of(tree["women"], tree["men"]) == [0, 1]


def test_reorder_must_send_the_whole_level(manager, tree):
    body = {"parent": str(tree["men"].pk), "category_ids": [str(tree["shoes"].pk)]}
    response = manager.post(REORDER, body, format="json")
    assert response.status_code == 400
    assert "category_ids" in response.data


def test_reorder_refuses_categories_from_another_level(manager, tree):
    body = {"parent": None, "category_ids": [str(tree["men"].pk), str(tree["women"].pk), str(tree["shirts"].pk)]}
    assert manager.post(REORDER, body, format="json").status_code == 400


def test_reorder_refuses_duplicates(manager, tree):
    ids = [str(tree["shoes"].pk), str(tree["shirts"].pk), str(tree["shoes"].pk)]
    body = {"parent": str(tree["men"].pk), "category_ids": ids}
    assert manager.post(REORDER, body, format="json").status_code == 400
    assert order_of(tree["shirts"], tree["shoes"]) == [0, 0]
