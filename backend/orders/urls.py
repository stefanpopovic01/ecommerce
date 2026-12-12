from django.urls import path

from .views import CheckoutView, GuestOrderView, MyOrderDetailView, MyOrderListView

urlpatterns = [
    path("checkout/", CheckoutView.as_view(), name="checkout"),                            # POST
    path("orders/", MyOrderListView.as_view(), name="my_orders"),                          # GET, logged in
    path("orders/guest/<str:token>/", GuestOrderView.as_view(), name="guest_order"),       # GET, public link
    path("orders/<str:order_number>/", MyOrderDetailView.as_view(), name="my_order"),      # GET, logged in
]