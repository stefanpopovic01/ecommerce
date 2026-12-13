from django.urls import path, include

from rest_framework.routers import DefaultRouter

from .views import RegisterView, MyTokenObtainPairView, MeView, GoogleLoginView, VerifyEmailView, ResendVerificationEmailView, PasswordResetRequestView, PasswordResetConfirmView, ChangePasswordView
from .views import AccountDeletionConfirmView, AccountDeletionRequestView, AddressViewSet, CsrfTokenView, CookieTokenRefreshView, LogoutView

router = DefaultRouter()
router.register("addresses", AddressViewSet, basename="address")

urlpatterns = [
    path('csrf/', CsrfTokenView.as_view(), name='csrf_token'), # GET, sets the csrftoken cookie and returns the token
    path('register/', RegisterView.as_view(), name='auth_register'), # POST
    path('login/', MyTokenObtainPairView.as_view(), name='token_obtain_pair'), # POST
    # Both under token/, the refresh cookie's path, so the browser sends that cookie to them and nowhere else.
    path('token/refresh/', CookieTokenRefreshView.as_view(), name='token_refresh'), # POST, refresh cookie (or {"refresh"} in the body)
    path('token/logout/', LogoutView.as_view(), name='logout'), # POST, refresh cookie (or {"refresh"} in the body)
    path('google/', GoogleLoginView.as_view(), name='google_login'), # POST {"credential": "..."}
    path('verify-email/', VerifyEmailView.as_view(), name='verify_email'), # POST {"uid": "...", "token": "..."}
    path('verify-email/resend/', ResendVerificationEmailView.as_view(), name='verify_email_resend'), # POST, authenticated
    path("password-reset/", PasswordResetRequestView.as_view(), name="password_reset"),                 # POST {"email": "..."}
    path("password-reset/confirm/", PasswordResetConfirmView.as_view(), name="password_reset_confirm"),  # POST {"uid", "token", "password"}
    path("password-change/", ChangePasswordView.as_view(), name="password_change"),  # POST {"old_password", "new_password"}, authenticated
    path("me/delete/request/", AccountDeletionRequestView.as_view(), name="account_deletion_request"),  # POST, authenticated
    path("me/delete/confirm/", AccountDeletionConfirmView.as_view(), name="account_deletion_confirm"),  # POST {"uid", "token"}
    path('me/', MeView.as_view(), name='me'),
    path("", include(router.urls))
]