from rest_framework.routers import DefaultRouter

from .staff_views import StaffCategoryViewSet, StaffProductViewSet

router = DefaultRouter()
router.register("categories", StaffCategoryViewSet, basename="staff-category")
router.register("products", StaffProductViewSet, basename="staff-product")

urlpatterns = router.urls