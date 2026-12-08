from django.urls import path

from .views import CategoryTreeView, ProductDetailView, ProductListView


urlpatterns = [
    path("categories/", CategoryTreeView.as_view(), name="category_tree"),
    path("products/", ProductListView.as_view(), name="product_list"),
    path("products/<slug:slug>/", ProductDetailView.as_view(), name="product_detail"),
]