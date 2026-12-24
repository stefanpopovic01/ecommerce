import django_filters
from django.db.models import Exists, F, OuterRef, Q, Subquery

from .models import Category, CollectionProduct, Product, ProductVariant


class ProductFilter(django_filters.FilterSet):
    """
    Query parameters for the public product list:

        ?category=muskarci       the category and all its subcategories
        ?min_price=1000          cheapest variant costs at least 1000
        ?max_price=3000          cheapest variant costs at most 3000
        ?in_stock=true           at least one unit can be bought
        ?on_sale=true            at least one variant has a crossed-out price
        ?collection=letnja       products in that (active) collection, in the collection's order

    These filter on the annotations from ProductListView.get_queryset
    (min_price, available_stock, compare_at_price), so this FilterSet only
    works with that queryset.
    """

    category = django_filters.CharFilter(method="filter_category")
    min_price = django_filters.NumberFilter(method="filter_min_price")
    max_price = django_filters.NumberFilter(method="filter_max_price")
    in_stock = django_filters.BooleanFilter(method="filter_in_stock")
    on_sale = django_filters.BooleanFilter(method="filter_on_sale")
    collection = django_filters.CharFilter(method="filter_collection")

    class Meta:
        model = Product
        fields = []

    def filter_collection(self, queryset, name, value):
        # Exists() (not a join) so the price and stock sums aren't multiplied.
        # collection_position lets the view sort by the collection's own order.
        items = CollectionProduct.objects.filter(
            product=OuterRef("pk"), collection__slug=value, collection__is_active=True
        )
        return queryset.filter(Exists(items)).annotate(
            collection_position=Subquery(items.values("sort_order")[:1])
        )

    def filter_category(self, queryset, name, value):
        # One query: the id and parent of every category.
        rows = Category.objects.values("id", "slug", "parent_id")

        start_id = None
        children = {}  # parent id -> [child ids]
        for row in rows:
            if row["slug"] == value:
                start_id = row["id"]
            if row["parent_id"] is not None:
                children.setdefault(row["parent_id"], []).append(row["id"])

        if start_id is None:
            return queryset.none()  # unknown category: no products

        # Walk down the tree: start with the chosen category, keep adding
        # the children of every category collected so far.
        ids = [start_id]
        for category_id in ids:  # the list grows while we loop over it
            ids.extend(children.get(category_id, []))

        return queryset.filter(category_id__in=ids)

    def filter_min_price(self, queryset, name, value):
        return queryset.filter(min_price__gte=value)

    def filter_max_price(self, queryset, name, value):
        # Compare with the CHEAPEST variant: a product "from 1990" fits a
        # 2000 budget even if its XL costs more.
        return queryset.filter(min_price__lte=value)

    def filter_in_stock(self, queryset, name, value):
        if value:
            return queryset.filter(available_stock__gt=0)
        return queryset  # nobody filters for "only sold-out"

    def filter_on_sale(self, queryset, name, value):
        if value:
            return queryset.filter(compare_at_price__isnull=False)
        return queryset


class StaffProductFilter(django_filters.FilterSet):
    """
    Filters for the staff product list (all statuses):

        ?search=majica           name or any variant's SKU contains the text
        ?status=draft            draft / active / archived
        ?category=<uuid>         exactly this category (no subcategories)
        ?in_stock=false          only products with nothing left to sell
    """

    search = django_filters.CharFilter(method="filter_search")
    status = django_filters.ChoiceFilter(choices=Product.Status.choices)
    category = django_filters.UUIDFilter(field_name="category_id")
    in_stock = django_filters.BooleanFilter(method="filter_in_stock")

    class Meta:
        model = Product
        fields = []

    def filter_search(self, queryset, name, value):
        # Exists() checks the SKUs in a subquery instead of joining variants again,
        # so the annotated sums (stock, prices) aren't multiplied by the extra join.
        sku_match = ProductVariant.objects.filter(product=OuterRef("pk"), sku__icontains=value)
        return queryset.filter(Q(name__icontains=value) | Q(Exists(sku_match)))

    def filter_in_stock(self, queryset, name, value):
        if value:
            return queryset.filter(available_stock__gt=0)
        return queryset.filter(Q(available_stock__lte=0) | Q(available_stock__isnull=True))

class StaffStockFilter(django_filters.FilterSet):
    """
    Filters for the staff stock list (one row per variant):

        ?search=MAJ-M            the SKU or the product's name contains the text
        ?level=low               at or under its low-stock threshold (sold out included)
        ?level=out               nothing left to sell

    The levels count only what customers can buy (active variants of active products),
    the same rule as the dashboard's "Pri kraju" list: a draft starts at 0 and would
    otherwise fill the sold-out list. Works on StaffStockListView's queryset (`available`).
    """

    search = django_filters.CharFilter(method="filter_search")
    level = django_filters.ChoiceFilter(choices=[("low", "low"), ("out", "out")], method="filter_level")

    class Meta:
        model = ProductVariant
        fields = []

    def filter_search(self, queryset, name, value):
        return queryset.filter(Q(sku__icontains=value) | Q(product__name__icontains=value))

    def filter_level(self, queryset, name, value):
        on_sale = queryset.filter(product__status=Product.Status.ACTIVE)
        if value == "low":
            return on_sale.filter(available__lte=F("inventory__low_stock_threshold"))
        return on_sale.filter(available__lte=0)
