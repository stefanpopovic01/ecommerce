from django.urls import path
from rest_framework.routers import DefaultRouter

from .staff_views import StaffCategoryViewSet, StaffLowStockView, StaffProductViewSet, StaffVariantViewSet

router = DefaultRouter()
router.register("categories", StaffCategoryViewSet, basename="staff-category")
router.register("products", StaffProductViewSet, basename="staff-product")
router.register("variants", StaffVariantViewSet, basename="staff-variant")

urlpatterns = [
    path("stock/low/", StaffLowStockView.as_view(), name="staff-low-stock"),
] + router.urls