from django.urls import path

from .views import CartItemDetailView, CartItemsView, CartMergeView, CartView

urlpatterns = [
    path("cart/", CartView.as_view(), name="cart"),                                   # GET
    path("cart/items/", CartItemsView.as_view(), name="cart_items"),                  # POST {variant, quantity}
    path("cart/items/<uuid:item_id>/", CartItemDetailView.as_view(), name="cart_item"),  # PATCH {quantity}, DELETE
    path("cart/merge/", CartMergeView.as_view(), name="cart_merge"),                  # POST, logged in
]