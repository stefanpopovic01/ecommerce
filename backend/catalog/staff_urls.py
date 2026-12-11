from rest_framework.routers import DefaultRouter

from .staff_views import StaffCategoryViewSet, StaffProductViewSet, StaffVariantViewSet

router = DefaultRouter()
router.register("categories", StaffCategoryViewSet, basename="staff-category")
router.register("products", StaffProductViewSet, basename="staff-product")
router.register("variants", StaffVariantViewSet, basename="staff-variant")

urlpatterns = router.urls