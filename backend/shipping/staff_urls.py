from rest_framework.routers import SimpleRouter

from .views import StaffShippingMethodViewSet

router = SimpleRouter()
router.register("shipping-methods", StaffShippingMethodViewSet, basename="staff-shipping-method")

urlpatterns = router.urls