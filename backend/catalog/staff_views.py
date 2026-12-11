from django.db.models import Count, F, Max, Min, Prefetch, Q, Sum
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import mixins, status, viewsets
from rest_framework.filters import OrderingFilter
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from core.permissions import StrictModelPermissions

from .filters import StaffProductFilter
from .models import Category, Product, ProductImage, ProductVariant
from .staff_serializers import (
    StaffCategorySerializer,
    StaffProductCreateSerializer,
    StaffProductDetailSerializer,
    StaffProductListSerializer,
    StaffProductUpdateSerializer,
    StaffVariantSerializer,
    StaffVariantWriteSerializer,
)


# --- Categories -------------------------------------------------------------

class StaffCategoryViewSet(viewsets.ModelViewSet):
    """
    Manage categories from the dashboard.

    The list is flat and unpaginated (a shop has dozens of categories, not thousands);
    each category carries its parent's id, so the dashboard builds the tree itself.
    """
    permission_classes = [IsAdminUser, StrictModelPermissions]
    serializer_class = StaffCategorySerializer
    pagination_class = None
    http_method_names = ["get", "post", "patch", "delete"]
    queryset = Category.objects.annotate(product_count=Count("products")).order_by("sort_order", "name")

    def destroy(self, request, *args, **kwargs):
        category = self.get_object()

        # Refuse instead of letting the database decide: subcategories are PROTECTed (500),
        # and products would silently lose their category (SET_NULL).
        if category.children.exists():
            return Response(
                {"detail": "Move or delete this category's subcategories first."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if category.products.exists():
            return Response(
                {"detail": "Move this category's products to another category first."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        category.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


# --- Products ---------------------------------------------------------------

@extend_schema_view(
    create=extend_schema(request=StaffProductCreateSerializer, responses={201: StaffProductDetailSerializer}),
    partial_update=extend_schema(request=StaffProductUpdateSerializer, responses=StaffProductDetailSerializer),
)
class StaffProductViewSet(viewsets.ModelViewSet):
    """
    Manage products from the dashboard: every status, with stock numbers.

    Products are never deleted (orders and stock history point at their variants):
    set status to "archived" instead. Variants, stock and images have their own endpoints.
    """
    permission_classes = [IsAdminUser, StrictModelPermissions]
    http_method_names = ["get", "post", "patch"]
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    filterset_class = StaffProductFilter
    ordering_fields = ["created_at", "updated_at", "name", "min_price", "available_stock"]
    ordering = ["-created_at"]

    def get_queryset(self):
        if self.action == "list":
            active = Q(variants__is_active=True)
            return (
                Product.objects.select_related("category")
                .annotate(
                    min_price=Min("variants__price", filter=active),
                    max_price=Max("variants__price", filter=active),
                    variant_count=Count("variants"),
                    available_stock=Sum(
                        F("variants__inventory__quantity") - F("variants__inventory__reserved_quantity"),
                        filter=active,
                    ),
                )
                .prefetch_related(
                    Prefetch(
                        "images",
                        queryset=ProductImage.objects.order_by("sort_order", "created_at")[:1],
                        to_attr="primary_images",
                    )
                )
            )
        return Product.objects.select_related("category").prefetch_related(
            Prefetch("variants", queryset=ProductVariant.objects.select_related("inventory").order_by("created_at")),
            Prefetch("images", queryset=ProductImage.objects.order_by("sort_order", "created_at")),
        )

    def get_serializer_class(self):
        return {
            "list": StaffProductListSerializer,
            "create": StaffProductCreateSerializer,
            "partial_update": StaffProductUpdateSerializer,
        }.get(self.action, StaffProductDetailSerializer)

    def _detail_response(self, product, status_code):
        product = self.get_queryset().get(pk=product.pk)  # reload with variants, stock and images
        return Response(StaffProductDetailSerializer(product).data, status=status_code)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        product = serializer.save()
        return self._detail_response(product, status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        serializer = self.get_serializer(self.get_object(), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        product = serializer.save()
        return self._detail_response(product, status.HTTP_200_OK)


# --- Variants ---------------------------------------------------------------

@extend_schema_view(
    create=extend_schema(request=StaffVariantWriteSerializer, responses={201: StaffVariantSerializer}),
    partial_update=extend_schema(request=StaffVariantWriteSerializer, responses=StaffVariantSerializer),
)
class StaffVariantViewSet(mixins.CreateModelMixin, mixins.RetrieveModelMixin,
                          mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """
    Add a variant to a product, view it, edit it, deactivate it (PATCH is_active=false).

    No list (a product's variants come with the product detail) and no delete:
    stock history and orders point at variants, so they're deactivated instead.
    """
    permission_classes = [IsAdminUser, StrictModelPermissions]
    http_method_names = ["get", "post", "patch"]
    queryset = ProductVariant.objects.select_related("inventory", "product")

    def get_serializer_class(self):
        if self.action == "retrieve":
            return StaffVariantSerializer
        return StaffVariantWriteSerializer

    def _variant_response(self, variant, status_code):
        variant = self.get_queryset().get(pk=variant.pk)  # reload with its inventory
        return Response(StaffVariantSerializer(variant).data, status=status_code)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return self._variant_response(serializer.save(), status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        serializer = self.get_serializer(self.get_object(), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        return self._variant_response(serializer.save(), status.HTTP_200_OK)