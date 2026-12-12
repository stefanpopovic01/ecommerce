
from django.contrib import admin
from django.urls import path, include

from django.conf import settings
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

admin.site.has_permission = lambda request: request.user.is_active and request.user.is_superuser

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/auth/", include("accounts.urls")),
    path("api/staff/", include("accounts.staff_urls")),
    path("api/staff/", include("catalog.staff_urls")),
    path("api/staff/", include("orders.staff_urls")),
    path("api/staff/", include("shipping.staff_urls")),
    path("api/staff/", include("discounts.staff_urls")),
    path("api/", include("catalog.urls")),
    path("api/", include("shipping.urls")),
    path("api/", include("cart.urls")),
    path("api/", include("orders.urls")),
]

if settings.DEBUG:
    urlpatterns += [
        path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
        path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    ]