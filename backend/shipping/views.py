from decimal import Decimal, InvalidOperation

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, viewsets
from rest_framework.exceptions import ValidationError
from rest_framework.generics import ListAPIView
from rest_framework.permissions import AllowAny, IsAdminUser

from core.permissions import StrictModelPermissions

from .models import ShippingMethod
from .serializers import ShippingMethodSerializer, StaffShippingMethodSerializer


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