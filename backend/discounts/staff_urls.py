from rest_framework.routers import DefaultRouter

from .staff_views import StaffDiscountCodeViewSet

router = DefaultRouter()
router.register("discount-codes", StaffDiscountCodeViewSet, basename="staff-discount-code")

urlpatterns = router.urls