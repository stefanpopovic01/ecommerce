from django.urls import path

from .views import (
    CategoryDetailView,
    CategoryTreeView,
    CollectionDetailView,
    CollectionListView,
    ProductDetailView,
    ProductListView,
    SitemapView,
)

urlpatterns = [
    path("categories/", CategoryTreeView.as_view(), name="category_tree"),
    path("categories/<slug:slug>/", CategoryDetailView.as_view(), name="category_detail"),
    path("collections/", CollectionListView.as_view(), name="collection_list"),
    path("collections/<slug:slug>/", CollectionDetailView.as_view(), name="collection_detail"),
    path("products/", ProductListView.as_view(), name="product_list"),
    path("products/<slug:slug>/", ProductDetailView.as_view(), name="product_detail"),
    path("sitemap/", SitemapView.as_view(), name="sitemap"),
]