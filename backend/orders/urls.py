from django.urls import path

from .views import CheckoutPreviewView, CheckoutView, GuestOrderView, MyOrderDetailView, MyOrderListView

urlpatterns = [
    path("checkout/", CheckoutView.as_view(), name="checkout"),                            # POST
    path("checkout/preview/", CheckoutPreviewView.as_view(), name="checkout_preview"),     # POST, nothing saved
    path("orders/", MyOrderListView.as_view(), name="my_orders"),                          # GET, logged in
    path("orders/guest/", GuestOrderView.as_view(), name="guest_order"),                   # GET, X-Order-Token header
    path("orders/<str:order_number>/", MyOrderDetailView.as_view(), name="my_order"),      # GET, logged in
]