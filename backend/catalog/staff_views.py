import logging
import time

import cloudinary
import cloudinary.uploader
import cloudinary.utils
from django.db import transaction
from django.db.models import Count, F, Max, Min, Prefetch, Q, Sum
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import generics, mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import OrderingFilter
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from core.permissions import StrictModelPermissions, require_perm

from .filters import StaffProductFilter, StaffStockFilter
from .inventory import InsufficientStock, adjust_stock, receive_stock
from .models import Category, Collection, CollectionProduct, Product, ProductImage, ProductVariant, StockMovement
from .staff_serializers import (
    ReorderCategoriesSerializer,
    StaffCategorySerializer,
    StaffProductCreateSerializer,
    StaffProductDetailSerializer,
    StaffProductListSerializer,
    StaffProductUpdateSerializer,
    StaffVariantSerializer,
    StaffVariantWriteSerializer,
    AdjustStockSerializer,
    LowStockSerializer,
    StaffStockRowSerializer,
    ReceiveStockSerializer,
    StockMovementSerializer,
    ThresholdSerializer,
    IMAGE_FOLDER,
    IMAGE_FORMATS,
    ReorderImagesSerializer,
    StaffImageSerializer,
    UploadSignatureSerializer,
    ReorderCollectionsSerializer,
    SetCollectionProductsSerializer,
    StaffCollectionProductSerializer,
    StaffCollectionSerializer,
)

logger = logging.getLogger(__name__)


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

    @extend_schema(request=ReorderCategoriesSerializer, responses=StaffCategorySerializer(many=True))
    @action(detail=False, methods=["post"],
            permission_classes=[IsAdminUser, require_perm("catalog.change_category")])
    def reorder(self, request):
        """Set the order of one level (a parent's subcategories, or the top level)."""
        serializer = ReorderCategoriesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ids = serializer.validated_data["category_ids"]

        # One transaction: either the whole level gets its new numbers, or none of it does.
        with transaction.atomic():
            categories = {category.pk: category for category in Category.objects.filter(pk__in=ids)}
            if len(categories) != len(ids):
                # One was deleted after the check above: someone else is editing this level.
                return Response(
                    {"category_ids": ["Send every category at this level exactly once, in the new order."]},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            for position, category_id in enumerate(ids):
                categories[category_id].sort_order = position
            Category.objects.bulk_update(categories.values(), ["sort_order"])

        # The whole list, like GET, so the dashboard can replace what it has.
        return Response(StaffCategorySerializer(self.get_queryset(), many=True).data)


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

    # --- Stock actions: the only way staff change stock, so every change is logged ---

    @extend_schema(request=ReceiveStockSerializer, responses=StaffVariantSerializer)
    @action(detail=True, methods=["post"],
            permission_classes=[IsAdminUser, require_perm("catalog.change_inventory")])
    def receive(self, request, pk=None):
        """A delivery arrived: add units to the shelf."""
        variant = self.get_object()
        serializer = ReceiveStockSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        receive_stock(variant, serializer.validated_data["quantity"],
                      user=request.user, note=serializer.validated_data["note"])
        return self._variant_response(variant, status.HTTP_200_OK)

    @extend_schema(request=AdjustStockSerializer, responses=StaffVariantSerializer)
    @action(detail=True, methods=["post"],
            permission_classes=[IsAdminUser, require_perm("catalog.change_inventory")])
    def adjust(self, request, pk=None):
        """Stock count correction: set the shelf quantity to what was actually counted."""
        variant = self.get_object()
        serializer = AdjustStockSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            adjust_stock(variant, serializer.validated_data["quantity"],
                         user=request.user, note=serializer.validated_data["note"])
        except InsufficientStock as e:
            return Response({"quantity": [str(e)]}, status=status.HTTP_400_BAD_REQUEST)
        return self._variant_response(variant, status.HTTP_200_OK)

    @extend_schema(request=ThresholdSerializer, responses=StaffVariantSerializer)
    @action(detail=True, methods=["post"],
            permission_classes=[IsAdminUser, require_perm("catalog.change_inventory")])
    def threshold(self, request, pk=None):
        """
        When this variant counts as running out (the "Pri kraju" list on the panel's home page). Not logged:
        no stock moves. update_fields writes only this column, so a sale or a delivery
        saved at the same moment keeps its quantity.
        """
        variant = self.get_object()
        serializer = ThresholdSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        inventory = variant.inventory
        inventory.low_stock_threshold = serializer.validated_data["low_stock_threshold"]
        inventory.save(update_fields=["low_stock_threshold", "updated_at"])
        return self._variant_response(variant, status.HTTP_200_OK)

    @extend_schema(responses=StockMovementSerializer(many=True))
    @action(detail=True, methods=["get"], url_path="stock-history",
            permission_classes=[IsAdminUser, require_perm("catalog.view_stockmovement")])
    def stock_history(self, request, pk=None):
        """Every stock change for this variant, newest first."""
        variant = self.get_object()
        movements = StockMovement.objects.filter(variant=variant).select_related("created_by")
        page = self.paginate_queryset(movements)
        return self.get_paginated_response(StockMovementSerializer(page, many=True).data)


class StaffStockListView(generics.ListAPIView):
    """
    Stock for the warehouse, one row per variant: active variants of active and draft
    products (goods for a draft are received before it goes on sale). Inactive variants
    and archived products are left out; they're still on their product page.

    ?ordering=sku (default), product__name, available; a comma adds a tie-breaker
    (available,sku: emptiest first).
    """
    permission_classes = [IsAdminUser, require_perm("catalog.view_inventory")]
    serializer_class = StaffStockRowSerializer
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    filterset_class = StaffStockFilter
    ordering_fields = ["sku", "product__name", "available"]
    ordering = ["sku"]

    def get_queryset(self):
        return (
            ProductVariant.objects.filter(is_active=True)
            .exclude(product__status=Product.Status.ARCHIVED)
            .select_related("product", "inventory")
            .annotate(available=F("inventory__quantity") - F("inventory__reserved_quantity"))
        )


class StaffLowStockView(generics.ListAPIView):
    """
    Active variants of active products that are at or below their low-stock threshold
    (sold out included), emptiest first: the dashboard's "needs reordering" list.
    """
    permission_classes = [IsAdminUser, require_perm("catalog.view_inventory")]
    serializer_class = LowStockSerializer

    def get_queryset(self):
        return (
            ProductVariant.objects.filter(is_active=True, product__status=Product.Status.ACTIVE)
            .select_related("product", "inventory")
            .annotate(available=F("inventory__quantity") - F("inventory__reserved_quantity"))
            .filter(available__lte=F("inventory__low_stock_threshold"))
            .order_by("available", "sku")
        )


# --- Images -----------------------------------------------------------------

@extend_schema_view(
    create=extend_schema(request=StaffImageSerializer, responses={201: StaffImageSerializer}),
)
class StaffImageViewSet(mixins.CreateModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin,
                        mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """
    Product images. Uploading happens in two steps, so files never pass through this server:

      1. POST upload-signature/  -> the browser gets a short-lived signature
      2. the browser uploads the file straight to Cloudinary with it, and gets back a public_id
      3. POST /                  -> attach that public_id to a product (optionally a variant)

    Then: PATCH to edit alt text, variant or position, POST reorder/ for the whole gallery,
    DELETE to remove (also deletes the file from Cloudinary).
    """
    permission_classes = [IsAdminUser, StrictModelPermissions]
    http_method_names = ["get", "post", "patch", "delete"]
    serializer_class = StaffImageSerializer
    queryset = ProductImage.objects.select_related("product", "variant")

    @extend_schema(request=None, responses=UploadSignatureSerializer)
    @action(detail=False, methods=["post"], url_path="upload-signature",
            permission_classes=[IsAdminUser, require_perm("catalog.add_productimage")])
    def upload_signature(self, request):
        """Sign one upload. The API secret never leaves the server; the signature is only valid for ~1 hour."""
        config = cloudinary.config()
        # Signed, so the browser can't drop or widen them: Cloudinary checks the real file
        # content and refuses anything else (SVG with scripts, PDF, PSD...).
        params = {"timestamp": int(time.time()), "folder": IMAGE_FOLDER, "allowed_formats": IMAGE_FORMATS}
        signature = cloudinary.utils.api_sign_request(params, config.api_secret)
        return Response({
            "upload_url": f"https://api.cloudinary.com/v1_1/{config.cloud_name}/image/upload",
            "api_key": config.api_key,
            **params,
            "signature": signature,
        })

    @extend_schema(request=ReorderImagesSerializer, responses=StaffImageSerializer(many=True))
    @action(detail=False, methods=["post"],
            permission_classes=[IsAdminUser, require_perm("catalog.change_productimage")])
    def reorder(self, request):
        """Set the gallery order: the first id becomes the main image."""
        serializer = ReorderImagesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ids = serializer.validated_data["image_ids"]

        with transaction.atomic():
            images = {img.pk: img for img in ProductImage.objects.filter(pk__in=ids)}
            for position, image_id in enumerate(ids):
                images[image_id].sort_order = position
            ProductImage.objects.bulk_update(images.values(), ["sort_order"])

        ordered = self.get_queryset().filter(pk__in=ids).order_by("sort_order")
        return Response(StaffImageSerializer(ordered, many=True).data)

    def perform_destroy(self, image):
        public_id = image.image.public_id if image.image else None
        image.delete()
        if public_id:
            # Only after the row is really gone; a failed Cloudinary call must not undo the delete.
            transaction.on_commit(lambda: _delete_from_cloudinary(public_id))


def _delete_from_cloudinary(public_id):
    try:
        cloudinary.uploader.destroy(public_id)
    except Exception:
        logger.exception("Could not delete %s from Cloudinary", public_id)


# --- Collections ------------------------------------------------------------

class StaffCollectionViewSet(viewsets.ModelViewSet):
    """
    Manage collections. Their products are set as a whole, in order, with
    POST {id}/products/ and read with GET {id}/products/.
    """
    permission_classes = [IsAdminUser, StrictModelPermissions]
    serializer_class = StaffCollectionSerializer
    pagination_class = None
    http_method_names = ["get", "post", "patch", "delete"]
    # order_by explicitly: Meta.ordering is ignored once annotate() groups the rows.
    queryset = Collection.objects.annotate(product_count=Count("items")).order_by("sort_order", "name")

    @extend_schema(methods=["GET"], request=None, responses=StaffCollectionProductSerializer(many=True))
    @extend_schema(methods=["POST"], request=SetCollectionProductsSerializer,
                   responses=StaffCollectionProductSerializer(many=True))
    @action(detail=True, methods=["get", "post"], url_path="products",
            permission_classes=[IsAdminUser, require_perm("catalog.view_collection")])
    def products(self, request, pk=None):
        collection = self.get_object()

        if request.method == "POST":
            # Replacing the product list edits the collection, so it needs change (not add) permission.
            if not request.user.has_perm("catalog.change_collection"):
                return Response({"detail": "You do not have permission to perform this action."},
                                status=status.HTTP_403_FORBIDDEN)
            serializer = SetCollectionProductsSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            ids = serializer.validated_data["product_ids"]
            with transaction.atomic():
                CollectionProduct.objects.filter(collection=collection).delete()
                CollectionProduct.objects.bulk_create(
                    CollectionProduct(collection=collection, product_id=pid, sort_order=position)
                    for position, pid in enumerate(ids)
                )

        items = (
            CollectionProduct.objects.filter(collection=collection)
            .select_related("product")
            .prefetch_related(
                # Each product's main photo, all in one query (as in the product list).
                Prefetch(
                    "product__images",
                    queryset=ProductImage.objects.order_by("sort_order", "created_at")[:1],
                    to_attr="primary_images",
                )
            )
        )
        return Response(StaffCollectionProductSerializer(items, many=True).data)

    @extend_schema(request=ReorderCollectionsSerializer, responses=StaffCollectionSerializer(many=True))
    @action(detail=False, methods=["post"],
            permission_classes=[IsAdminUser, require_perm("catalog.change_collection")])
    def reorder(self, request):
        """Set the order of all collections: it decides which ones the shop's home page shows."""
        serializer = ReorderCollectionsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ids = serializer.validated_data["collection_ids"]

        # One transaction: either every collection gets its new number, or none does.
        with transaction.atomic():
            collections = {collection.pk: collection for collection in Collection.objects.filter(pk__in=ids)}
            if len(collections) != len(ids):
                # One was deleted after the check above: someone else is editing collections.
                return Response(
                    {"collection_ids": ["Send every collection exactly once, in the new order."]},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            for position, collection_id in enumerate(ids):
                collections[collection_id].sort_order = position
            Collection.objects.bulk_update(collections.values(), ["sort_order"])

        # The whole list, like GET, so the dashboard can replace what it has.
        return Response(StaffCollectionSerializer(self.get_queryset(), many=True).data)