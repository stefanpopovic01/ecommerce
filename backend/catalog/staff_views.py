from django.db.models import Count
from rest_framework import status, viewsets
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from core.permissions import StrictModelPermissions

from .models import Category
from .staff_serializers import StaffCategorySerializer


# --- Categories -------------------------------------------------------------

class StaffCategoryViewSet(viewsets.ModelViewSet):
    """
    Manage categories from the dashboard.

    The list is flat and unpaginated (a shop has dozens of categories, not thousands);
    each category carries its parent's id, so the dashboard builds the tree itself.
    """
    permission_classes = [IsAdminUser, StrictModelPermissions]
    serializer_class = StaffCategorySerializer
    pagination_class = None
    http_method_names = ["get", "post", "patch", "delete"]
    queryset = Category.objects.annotate(product_count=Count("products")).order_by("sort_order", "name")

    def destroy(self, request, *args, **kwargs):
        category = self.get_object()

        # Refuse instead of letting the database decide: subcategories are PROTECTed (500),
        # and products would silently lose their category (SET_NULL).
        if category.children.exists():
            return Response(
                {"detail": "Move or delete this category's subcategories first."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if category.products.exists():
            return Response(
                {"detail": "Move this category's products to another category first."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        category.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)