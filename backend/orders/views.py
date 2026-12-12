from decimal import Decimal

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from cart.services import CART_TOKEN_HEADER
from cart.views import TOKEN_PARAM

from .models import Order
from .serializers import CheckoutSerializer, OrderSerializer
from .services import CheckoutError, place_order

# Which HTTP status each checkout refusal gets. 409 = "the world changed since you looked":
# the customer can fix it by reviewing the cart, which is different from bad input (400).
CHECKOUT_ERROR_STATUS = {
    "cart_not_found": status.HTTP_404_NOT_FOUND,
    "price_changed": status.HTTP_409_CONFLICT,
    "out_of_stock": status.HTTP_409_CONFLICT,
    "unavailable": status.HTTP_409_CONFLICT,
}


def load_order(order):
    return Order.objects.prefetch_related("items").get(pk=order.pk)


class CheckoutView(APIView):
    """
    Place an order from a cart. Guests send X-Cart-Token; customers their JWT.

    201: order created. 200: this cart was already ordered (double click, retried
    request): the same order is returned, nothing new is created.
    Refusals: {"code": ..., "detail": ...} plus details, e.g. new totals for price_changed.
    """
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "checkout"

    @extend_schema(
        parameters=[TOKEN_PARAM],
        request=CheckoutSerializer,
        responses={
            201: OrderSerializer,
            200: OpenApiResponse(OrderSerializer, description="Already ordered: the existing order."),
            400: OpenApiResponse(description="Invalid input, or address_required / shipping_method_unavailable / cart_empty / cart_not_active."),
            404: OpenApiResponse(description="cart_not_found"),
            409: OpenApiResponse(description="price_changed (with new totals), out_of_stock, unavailable"),
        },
    )
    def post(self, request):
        serializer = CheckoutSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            order, created = place_order(
                cart_id=data["cart_id"],
                user=request.user,
                cart_token=request.headers.get(CART_TOKEN_HEADER),
                email=data["email"],
                phone=data["phone"],
                shipping_method_id=data["shipping_method"],
                shipping_address=data.get("shipping_address") or {},
                billing_address=data["billing_address"],
                expected_total=data["expected_total"],
                customer_note=data["customer_note"],
            )
        except CheckoutError as error:
            # Money as "4580.00" strings like everywhere else (a raw Decimal would become a float in JSON)
            details = {k: f"{v:.2f}" if isinstance(v, Decimal) else v for k, v in error.details.items()}
            body = {"code": error.code, "detail": str(error), **details}
            return Response(body, status=CHECKOUT_ERROR_STATUS.get(error.code, status.HTTP_400_BAD_REQUEST))

        return Response(OrderSerializer(load_order(order)).data,
                        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)