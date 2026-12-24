import django_filters
from django.db.models import Count, Exists, OuterRef, Q
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from core.permissions import StrictModelPermissions, require_perm

from .models import DiscountCode, DiscountUsage
from .staff_serializers import DiscountUsageSerializer, StaffDiscountCodeSerializer


class StaffDiscountCodeFilter(django_filters.FilterSet):
    """?is_active=true  ?type=percentage  ?search=zima (code or description)"""
    type = django_filters.ChoiceFilter(choices=DiscountCode.Type.choices)
    search = django_filters.CharFilter(method="filter_search")

    class Meta:
        model = DiscountCode
        fields = ["is_active"]

    def filter_search(self, queryset, name, value):
        return queryset.filter(Q(code__icontains=value.strip()) | Q(description__icontains=value.strip()))


class StaffDiscountCodeViewSet(viewsets.ModelViewSet):
    """
    Discount codes in the dashboard (Administrator only, through setup_groups).
    A used code can't be deleted (deactivate it) and its code, type and value are fixed.
    """
    permission_classes = [IsAdminUser, StrictModelPermissions]
    serializer_class = StaffDiscountCodeSerializer
    http_method_names = ["get", "post", "patch", "delete"]
    filter_backends = [DjangoFilterBackend]
    filterset_class = StaffDiscountCodeFilter

    def get_queryset(self):
        # One annotation, no other joins: the count can't be inflated (see the catalog's 24-vs-8).
        return DiscountCode.objects.annotate(
            times_used=Count("usages", filter=~Q(usages__order__status="cancelled")),
            # Any use at all, cancelled orders included: what locks code, type and value and
            # blocks deleting. A subquery, so it doesn't add rows to the count above.
            has_been_used=Exists(DiscountUsage.objects.filter(discount_code=OuterRef("pk"))),
        ).order_by("-created_at")

    def perform_create(self, serializer):
        code = serializer.save()
        code.times_used = 0                           # the response shows them; a new code has none
        code.has_been_used = False

    def perform_update(self, serializer):
        code = serializer.save()
        fresh = self.get_queryset().get(pk=code.pk)
        code.times_used, code.has_been_used = fresh.times_used, fresh.has_been_used

    @extend_schema(responses={204: None, 409: OpenApiResponse(description="Used codes can't be deleted.")})
    def destroy(self, request, *args, **kwargs):
        code = self.get_object()
        if code.usages.exists():
            return Response({"code": "discount_used", "detail": "This code has been used. Deactivate it instead."},
                            status=status.HTTP_409_CONFLICT)
        code.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(responses=DiscountUsageSerializer(many=True))
    @action(detail=True, methods=["get"], permission_classes=[IsAdminUser, require_perm("discounts.view_discountcode")])
    def usages(self, request, pk=None):
        """Orders that used this code, newest first (cancelled ones included, marked by order_status)."""
        code = self.get_object()
        page = self.paginate_queryset(code.usages.select_related("order").order_by("-created_at"))
        return self.get_paginated_response(DiscountUsageSerializer(page, many=True).data)