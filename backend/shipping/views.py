from decimal import Decimal, InvalidOperation

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from django.db import transaction
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.generics import ListAPIView
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.response import Response

from core.permissions import StrictModelPermissions, require_perm

from .couriers import courier_choices
from .models import ShippingMethod
from .serializers import (
    CourierSerializer,
    ReorderShippingMethodsSerializer,
    ShippingMethodSerializer,
    StaffShippingMethodSerializer,
)


@extend_schema(parameters=[OpenApiParameter(
    "subtotal", OpenApiTypes.DECIMAL, required=False,
    description="Cart subtotal; fills price_for_cart (0.00 when shipping is free).",
)])
class ShippingMethodListView(ListAPIView):
    """Shipping methods the customer can pick at checkout."""
    authentication_classes = []
    permission_classes = [AllowAny]
    serializer_class = ShippingMethodSerializer
    pagination_class = None
    queryset = ShippingMethod.objects.active()

    def get_serializer_context(self):
        context = super().get_serializer_context()
        raw = self.request.query_params.get("subtotal")
        if raw is not None:
            try:
                subtotal = Decimal(raw)
            except InvalidOperation:
                raise ValidationError({"subtotal": "Must be a number."})
            if not subtotal.is_finite() or subtotal < 0:
                raise ValidationError({"subtotal": "Must be a number, 0 or more."})
            context["subtotal"] = subtotal
        return context


class StaffShippingMethodViewSet(mixins.ListModelMixin, mixins.CreateModelMixin,
                                 mixins.RetrieveModelMixin, mixins.UpdateModelMixin,
                                 viewsets.GenericViewSet):
    """
    No delete on purpose: set is_active=false instead. Orders keep their own copy
    of the name and price, but old orders still point here.
    """
    permission_classes = [IsAdminUser, StrictModelPermissions]
    serializer_class = StaffShippingMethodSerializer
    pagination_class = None
    queryset = ShippingMethod.objects.all()

    @extend_schema(request=ReorderShippingMethodsSerializer, responses=StaffShippingMethodSerializer(many=True))
    @action(detail=False, methods=["post"],
            permission_classes=[IsAdminUser, require_perm("shipping.change_shippingmethod")])
    def reorder(self, request):
        """Set the order of all methods: checkout lists them in this order."""
        serializer = ReorderShippingMethodsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ids = serializer.validated_data["method_ids"]

        # One transaction: either every method gets its new number, or none does.
        with transaction.atomic():
            methods = {method.pk: method for method in ShippingMethod.objects.filter(pk__in=ids)}
            if len(methods) != len(ids):
                # Can't happen through the API (no delete), but the admin site can delete one.
                return Response(
                    {"method_ids": ["Send every shipping method exactly once, in the new order."]},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            for position, method_id in enumerate(ids):
                methods[method_id].sort_order = position
            ShippingMethod.objects.bulk_update(methods.values(), ["sort_order"])

        # The whole list, like GET, so the dashboard can replace what it has.
        return Response(StaffShippingMethodSerializer(self.get_queryset(), many=True).data)

    @extend_schema(responses=CourierSerializer(many=True))
    @action(detail=False, methods=["get"],
            permission_classes=[IsAdminUser, require_perm("shipping.view_shippingmethod")])
    def couriers(self, request):
        """The couriers this deployment has, for the method form. Only "manual" until one is integrated."""
        return Response([{"code": code, "name": name} for code, name in courier_choices()])

