from django.urls import path

from .views import CategoryTreeView

urlpatterns = [
    path("categories/", CategoryTreeView.as_view(), name="category_tree"),  # GET, public
]