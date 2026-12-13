from rest_framework.routers import SimpleRouter

from .staff_views import StaffDiscountCodeViewSet

router = SimpleRouter()
router.register("discount-codes", StaffDiscountCodeViewSet, basename="staff-discount-code")

urlpatterns = router.urls