from django.db.models import F, Max, Min, Prefetch, Q, Sum
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.generics import ListAPIView, RetrieveAPIView
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .filters import ProductFilter
from .models import Category, Collection, Product, ProductImage, ProductVariant
from .serializers import (
    CategoryDetailSerializer,
    CategoryTreeNodeSerializer,
    CollectionSerializer,
    ProductDetailSerializer,
    ProductListSerializer,
    SitemapSerializer,
)


class StableOrderingFilter(OrderingFilter):
    """
    OrderingFilter that always ends with newest first, then id.

    Sorting by price alone leaves products with the same price in no fixed order:
    Postgres may return them differently on each query, so across pages one product
    can appear twice and another never. The extra fields make every position fixed.
    """

    tie_breakers = ["-created_at", "pk"]

    def get_ordering(self, request, queryset, view):
        ordering = super().get_ordering(request, queryset, view) or []
        return [*ordering, *(field for field in self.tie_breakers if field not in ordering)]


class ProductListView(ListAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    serializer_class = ProductListSerializer

    filter_backends = [DjangoFilterBackend, SearchFilter, StableOrderingFilter]
    filterset_class = ProductFilter
    # __unaccent: compare without diacritics, on both sides (Django applies it to the
    # search text too), so "ociju", "očiju" and "OČIJU" all find "Krema za predeo oko očiju".
    # Many Serbian customers type without č, ć, š, ž and đ, especially on phones.
    search_fields = ["name__unaccent", "description__unaccent"]
    ordering_fields = ["created_at", "min_price", "name"]

    @property
    def ordering(self):
        # A collection page keeps the order staff chose; everything else: newest first.
        if self.request.query_params.get("collection"):
            return ["collection_position", "-created_at"]
        return ["-created_at"]

    def get_queryset(self):
        active_variants = Q(variants__is_active=True)

        return (
            Product.objects.filter(status=Product.Status.ACTIVE)
            .select_related("category")
            .annotate(
                min_price=Min("variants__price", filter=active_variants),
                max_price=Max("variants__price", filter=active_variants),
                compare_at_price=Max("variants__compare_at_price", filter=active_variants),
                available_stock=Sum(
                    F("variants__inventory__quantity") - F("variants__inventory__reserved_quantity"),
                    filter=active_variants,
                ),
            )
            .filter(min_price__isnull=False)
            .prefetch_related(
                Prefetch(
                    "images",
                    queryset=ProductImage.objects.order_by("sort_order", "created_at")[:1],
                    to_attr="primary_images",
                )
            )
        )


class ProductDetailView(RetrieveAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    serializer_class = ProductDetailSerializer
    lookup_field = "slug"

    def get_queryset(self):
        return (
            Product.objects.filter(status=Product.Status.ACTIVE)
            .select_related("category__parent")
            .prefetch_related(
                Prefetch("images", queryset=ProductImage.objects.order_by("sort_order", "created_at")),
                Prefetch(
                    "variants",
                    queryset=ProductVariant.objects.filter(is_active=True)
                    .select_related("inventory")
                    .order_by("created_at"),
                    to_attr="active_variants",
                ),
            )
        )


class CategoryDetailView(RetrieveAPIView):
    """One category's name, description and parent: the header and SEO tags of a category page."""
    authentication_classes = []
    permission_classes = [AllowAny]
    serializer_class = CategoryDetailSerializer
    lookup_field = "slug"
    queryset = Category.objects.select_related("parent")


class SitemapView(APIView):
    """Every public page's slug and last change, for the frontend's sitemap.xml."""
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(responses=SitemapSerializer)
    def get(self, request):
        products = Product.objects.filter(status=Product.Status.ACTIVE).values("slug", "updated_at")
        categories = Category.objects.values("slug", "updated_at")
        collections = Collection.objects.filter(is_active=True).values("slug", "updated_at")
        return Response({"products": list(products), "categories": list(categories),
                         "collections": list(collections)})


class CategoryTreeView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(responses=CategoryTreeNodeSerializer(many=True), operation_id="categories_tree")
    def get(self, request):
        categories = list(Category.objects.all())
        nodes = {}
        for c in categories:
            nodes[c.id] = {"id": c.id, "name": c.name, "slug": c.slug,
                           "image": c.image.public_id if c.image else None, "children": []}
        roots = []
        for c in categories:
            node = nodes[c.id]
            if c.parent_id is None:
                roots.append(node)
            else:
                nodes[c.parent_id]["children"].append(node)
        return Response(roots)



@extend_schema(parameters=[OpenApiParameter(
    "show_on_home", bool, description="true: only the collections shown as rows on the homepage."
)])
class CollectionListView(ListAPIView):
    """Active collections, for menus and the homepage. Products: /api/products/?collection=<slug>"""
    authentication_classes = []
    permission_classes = [AllowAny]
    serializer_class = CollectionSerializer
    pagination_class = None

    def get_queryset(self):
        collections = Collection.objects.filter(is_active=True)
        if self.request.query_params.get("show_on_home") == "true":
            collections = collections.filter(show_on_home=True)
        return collections


class CollectionDetailView(RetrieveAPIView):
    """One collection's name and description: the header and SEO tags of a collection page."""
    authentication_classes = []
    permission_classes = [AllowAny]
    serializer_class = CollectionSerializer
    lookup_field = "slug"
    queryset = Collection.objects.filter(is_active=True)