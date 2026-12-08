import django_filters

from .models import Category, Product


class ProductFilter(django_filters.FilterSet):
    """
    Query parameters for the public product list:

        ?category=muskarci       the category and all its subcategories
        ?min_price=1000          cheapest variant costs at least 1000
        ?max_price=3000          cheapest variant costs at most 3000
        ?in_stock=true           at least one unit can be bought
        ?on_sale=true            at least one variant has a crossed-out price

    These filter on the annotations from ProductListView.get_queryset
    (min_price, available_stock, compare_at_price), so this FilterSet only
    works with that queryset.
    """

    category = django_filters.CharFilter(method="filter_category")
    min_price = django_filters.NumberFilter(method="filter_min_price")
    max_price = django_filters.NumberFilter(method="filter_max_price")
    in_stock = django_filters.BooleanFilter(method="filter_in_stock")
    on_sale = django_filters.BooleanFilter(method="filter_on_sale")

    class Meta:
        model = Product
        fields = []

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