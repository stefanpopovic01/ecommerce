import django_filters
from django.db.models import Count, Exists, OuterRef, Prefetch, Q
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import OrderingFilter
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from core.permissions import StrictModelPermissions, require_perm

from . import services
from .models import Order, OrderEvent, OrderItem
from .services import OrderActionError
from .stats import order_stats
from .staff_serializers import (
    CancelSerializer,
    FiscalReceiptSerializer,
    NoteSerializer,
    OrderStatsSerializer,
    OrderSummarySerializer,
    PackSerializer,
    RequiredNoteSerializer,
    ReturnSerializer,
    ShipSerializer,
    StaffOrderDetailSerializer,
    StaffOrderListSerializer,
    UpdateDetailsSerializer,
)

MANAGE = [IsAdminUser, require_perm("orders.manage_orders")]
FULFILL = [IsAdminUser, require_perm("orders.fulfill_orders")]
PAYMENTS = [IsAdminUser, require_perm("orders.manage_payments")]

# 409: the order's state doesn't allow it (someone else may have just changed it).
# 400: what was sent is wrong (no reason, empty note, bad tracking number).
CONFLICT_CODES = {"invalid_transition", "not_editable", "not_shipped", "not_returned", "invalid_payment_change",
                  "not_packed"}


# Packed or further on, but nobody typed the fiscal receipt number yet. One condition for
# the list filter (?missing_receipt=true) and the summary's count, so they always agree.
MISSING_RECEIPT = Q(status__in=[Order.Status.PACKED, Order.Status.SHIPPED, Order.Status.DELIVERED],
                    fiscal_receipt_number="")


class StaffOrderFilter(django_filters.FilterSet):
    """
        ?status=pending                  one status
        ?payment_status=unpaid
        ?search=SR-7K4                   order number, email, phone, customer name, or a SKU in it
        ?created_from=2026-12-01         dates inclusive, shop's time zone
        ?created_to=2026-12-31
        ?is_guest=true
        ?missing_receipt=true            packed/shipped/delivered but no fiscal receipt number yet
    """
    status = django_filters.ChoiceFilter(choices=Order.Status.choices)
    payment_status = django_filters.ChoiceFilter(choices=Order.PaymentStatus.choices)
    search = django_filters.CharFilter(method="filter_search")
    created_from = django_filters.DateFilter(field_name="created_at", lookup_expr="date__gte")
    created_to = django_filters.DateFilter(field_name="created_at", lookup_expr="date__lte")
    is_guest = django_filters.BooleanFilter(field_name="user", lookup_expr="isnull")
    missing_receipt = django_filters.BooleanFilter(method="filter_missing_receipt")

    class Meta:
        model = Order
        fields = []

    def filter_missing_receipt(self, queryset, name, value):
        return queryset.filter(MISSING_RECEIPT) if value else queryset.exclude(MISSING_RECEIPT)

    def filter_search(self, queryset, name, value):
        value = value.strip()
        # SKU through Exists, not a join: a join would repeat orders with several matching items.
        has_sku = OrderItem.objects.filter(order=OuterRef("pk"), sku__icontains=value)
        return queryset.filter(
            Q(order_number__icontains=value) | Q(email__icontains=value) | Q(phone__icontains=value)
            | Q(shipping_address__full_name__icontains=value) | Q(billing_address__full_name__icontains=value)
            | Q(Exists(has_sku))
        )


def action_schema(request, description):
    return extend_schema(
        request=request, description=description,
        responses={200: StaffOrderDetailSerializer,
                   400: OpenApiResponse(description="{code, detail}: bad input"),
                   409: OpenApiResponse(description="{code, detail}: not allowed in the order's current state")},
    )


class StaffOrderViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """
    Orders in the dashboard. Reading needs view_order; each action its own permission
    (manage_orders / fulfill_orders / manage_payments). Every action returns the full
    order, so the dashboard just replaces what it shows.
    """
    permission_classes = [IsAdminUser, StrictModelPermissions]
    lookup_field = "order_number"
    filter_backends = [DjangoFilterBackend, OrderingFilter]
    filterset_class = StaffOrderFilter
    ordering_fields = ["created_at", "grand_total"]
    ordering = ["-created_at"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Order.objects.none()
        if self.action == "list":
            return Order.objects.prefetch_related("items")
        return Order.objects.select_related("user", "shipping_method").prefetch_related(
            "items", "shipments", "payments",
            Prefetch("events", queryset=OrderEvent.objects.select_related("created_by")),
        )

    def get_serializer_class(self):
        return StaffOrderListSerializer if self.action == "list" else StaffOrderDetailSerializer

    @extend_schema(responses=OrderSummarySerializer)
    @action(detail=False, methods=["get"])
    def summary(self, request):
        """
        How many orders are in each status, and how many still need a fiscal receipt: the
        dashboard's tab counts. One query with a filtered COUNT per number, instead of the
        dashboard sending a list request per tab just to read its count. Always over all
        orders (not the list's search or dates), so a tab's number doesn't change as you type.
        """
        counts = Order.objects.aggregate(
            total=Count("pk"),
            missing_receipt=Count("pk", filter=MISSING_RECEIPT),
            **{status: Count("pk", filter=Q(status=status)) for status in Order.Status.values},
        )
        return Response({
            "total": counts.pop("total"),
            "missing_receipt": counts.pop("missing_receipt"),
            "by_status": counts,        # what's left: one count per status
        })

    @extend_schema(responses=OrderStatsSerializer)
    @action(detail=False, methods=["get"])
    def stats(self, request):
        """
        Order count and value for today, the last 7 days and this month, day by day for the
        last 30 days, and the COD money still with couriers. Cancelled and returned orders
        don't count. The work is in orders/stats.py.
        """
        return Response(OrderStatsSerializer(order_stats()).data)

    def _run(self, request, action_fn, input_serializer=None):
        """Validate input, run the service, answer with the fresh order or {code, detail}."""
        order = self.get_object()
        data = {}
        if input_serializer is not None:
            serializer = input_serializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            data = serializer.validated_data
        try:
            action_fn(order, by=request.user, **data)
        except OrderActionError as error:
            code = status.HTTP_409_CONFLICT if error.code in CONFLICT_CODES else status.HTTP_400_BAD_REQUEST
            return Response({"code": error.code, "detail": str(error)}, status=code)
        fresh = self.get_queryset().get(pk=order.pk)
        return Response(StaffOrderDetailSerializer(fresh).data)

    @action_schema(NoteSerializer, "pending → confirmed (staff checked it / called the customer).")
    @action(detail=True, methods=["post"], permission_classes=MANAGE)
    def confirm(self, request, order_number=None):
        return self._run(request, services.confirm_order, NoteSerializer)

    @action_schema(PackSerializer, "confirmed → packed. Optionally with the fiscal receipt number.")
    @action(detail=True, methods=["post"], permission_classes=FULFILL)
    def pack(self, request, order_number=None):
        return self._run(request, services.pack_order, PackSerializer)

    @action_schema(FiscalReceiptSerializer, "Record or correct the fiscal receipt number (packed and later).")
    @action(detail=True, methods=["post"], permission_classes=FULFILL, url_path="fiscal-receipt")
    def fiscal_receipt(self, request, order_number=None):
        return self._run(request, services.set_fiscal_receipt, FiscalReceiptSerializer)

    @action_schema(ShipSerializer, "packed → shipped. Creates the shipment; manual courier needs tracking_number.")
    @action(detail=True, methods=["post"], permission_classes=FULFILL)
    def ship(self, request, order_number=None):
        return self._run(request, services.ship_order, ShipSerializer)

    @action_schema(NoteSerializer, "shipped → delivered (pickup orders: packed → delivered = collected).")
    @action(detail=True, methods=["post"], permission_classes=FULFILL)
    def deliver(self, request, order_number=None):
        return self._run(request, services.deliver_order, NoteSerializer)

    @action_schema(CancelSerializer, "Cancel before shipping: stock goes back, the COD payment fails.")
    @action(detail=True, methods=["post"], permission_classes=MANAGE)
    def cancel(self, request, order_number=None):
        return self._run(request, services.cancel_order, CancelSerializer)

    @action_schema(ReturnSerializer, "Goods came back (undelivered or withdrawn). restock=false if damaged.")
    @action(detail=True, methods=["post"], permission_classes=FULFILL, url_path="return")
    def return_order(self, request, order_number=None):        # "return" is a Python keyword
        return self._run(request, services.return_order, ReturnSerializer)

    @action_schema(NoteSerializer, "COD money arrived. Shipped or delivered orders, or returned ones whose payment is still pending (withdrawal before the courier paid out).")
    @action(detail=True, methods=["post"], permission_classes=PAYMENTS, url_path="mark-paid")
    def mark_paid(self, request, order_number=None):
        return self._run(request, services.mark_paid, NoteSerializer)

    @action_schema(NoteSerializer, "Money sent back. Only paid orders that were returned.")
    @action(detail=True, methods=["post"], permission_classes=PAYMENTS, url_path="mark-refunded")
    def mark_refunded(self, request, order_number=None):
        return self._run(request, services.mark_refunded, NoteSerializer)

    @action_schema(RequiredNoteSerializer, "Internal note on the timeline (customers never see it).")
    @action(detail=True, methods=["post"], permission_classes=MANAGE)
    def notes(self, request, order_number=None):
        return self._run(request, services.add_note, RequiredNoteSerializer)

    @action_schema(UpdateDetailsSerializer, "Change phone, addresses or note. Only before packing.")
    @action(detail=True, methods=["patch"], permission_classes=MANAGE)
    def details(self, request, order_number=None):
        return self._run(request, services.update_order_details, UpdateDetailsSerializer)