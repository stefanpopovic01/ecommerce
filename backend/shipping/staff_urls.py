from rest_framework.routers import DefaultRouter

from .views import StaffShippingMethodViewSet

router = DefaultRouter()
router.register("shipping-methods", StaffShippingMethodViewSet, basename="staff-shipping-method")

urlpatterns = router.urls