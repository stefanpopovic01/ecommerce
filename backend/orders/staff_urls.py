from rest_framework.routers import SimpleRouter

from .staff_views import StaffOrderViewSet

router = SimpleRouter()
router.register("orders", StaffOrderViewSet, basename="staff-order")

urlpatterns = router.urls