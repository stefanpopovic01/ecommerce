from django.urls import path

from .views import CategoryDetailView, CategoryTreeView, ProductDetailView, ProductListView, SitemapView

urlpatterns = [
    path("categories/", CategoryTreeView.as_view(), name="category_tree"),
    path("categories/<slug:slug>/", CategoryDetailView.as_view(), name="category_detail"),
    path("products/", ProductListView.as_view(), name="product_list"),
    path("products/<slug:slug>/", ProductDetailView.as_view(), name="product_detail"),
    path("sitemap/", SitemapView.as_view(), name="sitemap"),
]