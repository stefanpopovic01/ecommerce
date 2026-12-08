from django.db.models import F, Max, Min, Q, Sum
from django.db.models import Prefetch
from django_filters.rest_framework import DjangoFilterBackend

from rest_framework.views import APIView
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.generics import ListAPIView, RetrieveAPIView
from rest_framework.filters import OrderingFilter, SearchFilter
from drf_spectacular.utils import extend_schema

from .models import Category, Product, ProductImage, ProductVariant
from .serializers import CategoryDetailSerializer, ProductDetailSerializer, ProductListSerializer, CategoryTreeNodeSerializer, SitemapSerializer
from .filters import ProductFilter


class CategoryTreeView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(responses=CategoryTreeNodeSerializer(many=True), operation_id="categories_tree")
    def get(self, request):

        rows = list(Category.objects.values("id", "name", "slug", "parent_id"))
        nodes = {}

        for r in rows:
            nodes[r['id']] = {
                'id': r['id'],
                'name': r['name'],
                'slug': r['slug'],
                'children': [],
            }

        roots = []
        for r in rows:
            node = nodes[r['id']]
            if r['parent_id'] is None:
                roots.append(node)
            else:
                nodes[r['parent_id']]['children'].append(node)

        return Response(roots)



class ProductListView(ListAPIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    serializer_class = ProductListSerializer

    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_class = ProductFilter
    search_fields = ["name", "description"]
    ordering_fields = ["created_at", "min_price", "name"]
    ordering = ["-created_at"]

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
        return Response({"products": list(products), "categories": list(categories)})