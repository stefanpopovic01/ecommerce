from rest_framework.routers import DefaultRouter

from .staff_views import StaffOrderViewSet

router = DefaultRouter()
router.register("orders", StaffOrderViewSet, basename="staff-order")

urlpatterns = router.urls