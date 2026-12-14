from django.db.models import Prefetch
from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, extend_schema
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from catalog.models import ProductImage

from .models import Cart, CartItem
from .serializers import AddItemSerializer, CartSerializer, UpdateItemSerializer
from .services import (
    CART_TOKEN_HEADER,
    CartError,
    add_item,
    get_cart,
    merge_guest_cart,
    remove_item,
    set_quantity,
)

TOKEN_PARAM = OpenApiParameter(
    CART_TOKEN_HEADER, location=OpenApiParameter.HEADER, required=False,
    description="Guests only: the token from an earlier cart response.",
)


def load_cart(cart):
    """Reload a cart with everything the response needs, in 3 queries."""
    if cart is None:
        return None
    items = CartItem.objects.select_related("variant__product", "variant__inventory").prefetch_related(
        Prefetch(
            "variant__product__images",
            queryset=ProductImage.objects.order_by("sort_order", "created_at")[:1],
            to_attr="primary_images",
        )
    )
    return Cart.objects.prefetch_related(Prefetch("items", queryset=items)).get(pk=cart.pk)


def cart_response(cart, status_code=status.HTTP_200_OK):
    return Response(CartSerializer.build(load_cart(cart)), status=status_code)


CART_ERROR_RESPONSE = OpenApiResponse(
    description='{code, detail}: unavailable, out_of_stock, not_enough_stock (+ available), '
                'over_limit (+ max_quantity), cart_not_active (reload the cart). Or field errors for bad input.'
)


def cart_error_response(error):
    body = {"code": error.code, "detail": str(error)}
    if error.available is not None:
        body["available"] = error.available
    if error.max_quantity is not None:
        body["max_quantity"] = error.max_quantity
    return Response(body, status=status.HTTP_400_BAD_REQUEST)


def find_item(request, item_id):
    cart = get_cart(request)
    return cart.items.filter(pk=item_id).first() if cart else None


class CartView(APIView):
    """The current cart. Guests send X-Cart-Token; logged-in customers just their JWT."""
    permission_classes = [AllowAny]

    @extend_schema(parameters=[TOKEN_PARAM], responses=CartSerializer)
    def get(self, request):
        return cart_response(get_cart(request))


class CartItemsView(APIView):
    """Add to cart. A guest without a cart gets one: the response's token identifies it from then on."""
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "cart"

    @extend_schema(parameters=[TOKEN_PARAM], request=AddItemSerializer,
                   responses={200: CartSerializer, 400: CART_ERROR_RESPONSE})
    def post(self, request):
        serializer = AddItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cart = get_cart(request, create=True)
        try:
            add_item(cart, serializer.validated_data["variant"], serializer.validated_data["quantity"])
        except CartError as e:
            return cart_error_response(e)
        return cart_response(cart)


class CartItemDetailView(APIView):
    """Change a line's quantity, or remove it."""
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "cart"

    @extend_schema(parameters=[TOKEN_PARAM], request=UpdateItemSerializer,
                   responses={200: CartSerializer, 400: CART_ERROR_RESPONSE})
    def patch(self, request, item_id):
        item = find_item(request, item_id)
        if item is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        serializer = UpdateItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            set_quantity(item, serializer.validated_data["quantity"])
        except CartError as e:
            return cart_error_response(e)
        return cart_response(item.cart)

    @extend_schema(parameters=[TOKEN_PARAM], request=None, responses=CartSerializer)
    def delete(self, request, item_id):
        item = find_item(request, item_id)
        if item is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        cart = item.cart
        remove_item(item)
        return cart_response(cart)


class CartMergeView(APIView):
    """
    Call right after login, with the guest cart's X-Cart-Token: its items move into
    the customer's cart and the guest token stops working.
    """
    permission_classes = [IsAuthenticated]

    @extend_schema(parameters=[TOKEN_PARAM], request=None, responses=CartSerializer)
    def post(self, request):
        token = request.headers.get(CART_TOKEN_HEADER)
        guest_cart = (
            Cart.objects.filter(token=token, user__isnull=True, status=Cart.Status.ACTIVE).first()
            if token else None
        )
        if guest_cart is None:
            return cart_response(get_cart(request))  # nothing to merge
        return cart_response(merge_guest_cart(guest_cart, request.user))