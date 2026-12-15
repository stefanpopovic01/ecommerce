import logging

from django.conf import settings
from django.db import transaction
from django.middleware.csrf import get_token
from django.utils import timezone

from rest_framework.views import APIView
from rest_framework import generics, status
from rest_framework.viewsets import ModelViewSet
from rest_framework.exceptions import AuthenticationFailed, Throttled
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView
from drf_spectacular.utils import extend_schema

from . import login_limits
from .authentication import enforce_csrf
from .cookies import clear_auth_cookies, set_auth_cookies
from .mail import EMAIL_NOT_SENT_RESPONSE, send_or_503
from .models import User, Address
from .throttles import PasswordResetEmailThrottle
from .services import get_or_create_google_user, send_verification_email, send_password_reset_email, reset_password, change_password, delete_account, send_account_deletion_email
from .services import lock_refresh_token
from .serializers import UserSerializer, RegisterSerializer, MyTokenObtainPairSerializer, DeleteAccountSerializer, GoogleLoginSerializer, VerifyEmailSerializer, PasswordResetRequestSerializer, PasswordResetConfirmSerializer, ChangePasswordSerializer
from .serializers import AccountDeletionConfirmSerializer, AddressSerializer, RevokeCheckingTokenRefreshSerializer
from .serializers import DetailResponseSerializer, TokenPairSerializer, UserResponseSerializer, CsrfTokenSerializer, RefreshTokenBodySerializer

logger = logging.getLogger(__name__)



class CsrfTokenView(APIView):
    """Give the frontend a CSRF token, as a cookie and in the body.

    The frontend calls this once when it loads, keeps the token from the body in
    memory and sends it as X-CSRFToken on POST/PATCH/DELETE. get_token() also
    makes Django's CSRF middleware set the csrftoken cookie on this response; the
    browser then sends that cookie back by itself, and Django compares the two.
    Returning the token in the body means frontend code on another subdomain
    (www.shop.rs) doesn't have to read a cookie that belongs to api.shop.rs.
    """
    authentication_classes = []  # works the same logged in or not, even with an expired cookie
    permission_classes = [AllowAny]

    @extend_schema(responses=CsrfTokenSerializer)
    def get(self, request):
        return Response({"csrf_token": get_token(request)})



class RegisterView(generics.CreateAPIView):
    """Create a customer account and log them in: cookies like login, the body has only the user.

    The customer doesn't have to log in again right after registering; an unverified
    account can already log in anyway, so a second step would protect nothing.
    CSRF is checked for the same reason as on login: this endpoint sets login
    cookies, so another site must not be able to log the visitor's browser into
    an account the attacker just created (login CSRF).
    """
    queryset = User.objects.all()
    serializer_class = RegisterSerializer
    authentication_classes = []  # public: a stale login cookie must not turn this into a 401
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "register"

    @extend_schema(responses={201: UserResponseSerializer})
    def post(self, request, *args, **kwargs):
        enforce_csrf(request)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        user = serializer.instance

        refresh = RefreshToken.for_user(user)
        response = Response(
            {"user": UserSerializer(user, context={"request": request}).data},
            status=status.HTTP_201_CREATED,
        )
        return set_auth_cookies(response, refresh.access_token, refresh)

    def perform_create(self, serializer):
        user = serializer.save()
        # No transaction is open here, so Django runs this at once; the user row is already
        # committed by then (autocommit). Inside a transaction it would wait for the commit.
        # robust=True: if the mail server fails, the error is logged (and reaches Sentry) and the
        # customer is still registered; they can ask for a new link with "resend verification".
        transaction.on_commit(lambda: send_verification_email(user), robust=True)



class MyTokenObtainPairView(TokenObtainPairView):
    """Log in with email and password: tokens go into cookies, the body has only the user.

    CSRF is checked even though nobody is logged in yet. Without it, a hidden
    form on another site could log the visitor's browser into the attacker's
    account (login CSRF), and whatever they then saved would be the attacker's.
    simplejwt's base view already has authentication_classes = (), so a stale
    cookie can't block logging in.

    Two limits: attempts per IP (the "login" throttle) and failed logins per email
    (login_limits), so many IPs can't keep guessing one account's password.
    """
    serializer_class = MyTokenObtainPairSerializer
    throttle_classes = [ScopedRateThrottle] 
    throttle_scope = "login"

    @extend_schema(responses=UserResponseSerializer)
    def post(self, request, *args, **kwargs):
        enforce_csrf(request)
        email = request.data.get("email") if isinstance(request.data, dict) else None
        if login_limits.is_blocked(email):   # before the password check: a refused attempt tests no guess
            raise Throttled(detail="Too many failed logins for this email. "
                                   "Try again later, or reset your password.")
        serializer = self.get_serializer(data=request.data)
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError as e:
            raise InvalidToken(e.args[0]) from e
        except AuthenticationFailed:
            login_limits.record_failure(email)   # wrong password, unknown email or inactive account
            raise

        data = serializer.validated_data
        response = Response({"user": data["user"]})
        return set_auth_cookies(response, data["access"], data["refresh"])



class CookieTokenRefreshView(TokenRefreshView):
    """Swap a refresh token for a new pair (rotation: the old refresh token is blacklisted).

    Browser: the refresh token comes from its cookie, CSRF is checked, and the
    new pair goes back into cookies. Other clients (tests, a future mobile app)
    send {"refresh": "..."} and get the new pair in the body: they already hold
    tokens in their own code, so returning them hides nothing.

    A failed refresh returns 401 and deliberately does NOT clear the cookies.
    With two tabs refreshing at once, one succeeds and gets new cookies, the
    other fails because its (same, old) token was just blacklisted (the row lock
    in lock_refresh_token makes sure only one can win). If that
    failure cleared the cookies, it would delete the new ones and log the user out.
    """
    serializer_class = RevokeCheckingTokenRefreshSerializer
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "token_refresh"

    @extend_schema(
        request=RefreshTokenBodySerializer,
        responses={200: TokenPairSerializer},
        description="With the refresh cookie: sets new cookies, body is {\"detail\"}. "
                    "With {\"refresh\"} in the body: returns the new pair in the body.",
    )
    def post(self, request, *args, **kwargs):
        cookie_token = request.COOKIES.get(settings.AUTH_COOKIE_REFRESH)
        if cookie_token:
            enforce_csrf(request)
            data = {"refresh": cookie_token}
        else:
            data = request.data

        serializer = self.get_serializer(data=data)
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError as e:
            raise InvalidToken(e.args[0]) from e

        tokens = serializer.validated_data
        if cookie_token:
            response = Response({"detail": "Token refreshed."})
            return set_auth_cookies(response, tokens["access"], tokens["refresh"])
        return Response(tokens)



class LogoutView(APIView):
    """Blacklist the refresh token and clear the login cookies.

    Always 200, even if the token is missing, expired or already blacklisted:
    someone who clicks "Log out" must end up logged out whatever state their
    token is in. The access token can't be revoked; it simply expires (10 min),
    and its cookie is deleted here.
    """
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(request=RefreshTokenBodySerializer, responses=DetailResponseSerializer)
    def post(self, request):
        raw_token = request.COOKIES.get(settings.AUTH_COOKIE_REFRESH)
        if raw_token:
            enforce_csrf(request)
        elif isinstance(request.data, dict):
            raw_token = request.data.get("refresh")

        if isinstance(raw_token, str) and raw_token:
            try:
                with transaction.atomic():                # a refresh with this token at the same moment can't slip a new one out
                    refresh = RefreshToken(raw_token)
                    lock_refresh_token(refresh)
                    refresh.blacklist()
            except TokenError:
                pass  # already invalid or blacklisted: nothing left to revoke

        return clear_auth_cookies(Response({"detail": "Logged out."}))



class MeView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = UserSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "patch", "delete"]
    throttle_scope = "account_deletion"

    def get_throttles(self):
        # Only DELETE checks the password, so only DELETE is limited: otherwise a
        # stolen session could use it to test password guesses. Same counter as
        # the email-link deletion request.
        if self.request.method == "DELETE":
            return [ScopedRateThrottle()]
        return []

    def get_object(self):
        return self.request.user

    @extend_schema(request=DeleteAccountSerializer, responses={204: None})
    def destroy(self, request, *args, **kwargs):
        user = self.get_object()

        if not user.has_usable_password():
            return Response(
                {"detail": "Your account uses Google sign-in. Request a deletion link instead."},
                status=status.HTTP_400_BAD_REQUEST,
        )

        if user.is_staff:
            return Response(
                {"detail": "Staff accounts are managed by an administrator."},
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = DeleteAccountSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)

        delete_account(user)
        return clear_auth_cookies(Response(status=status.HTTP_204_NO_CONTENT))

# Context as a dictionary where you can put extra information that a serializer needs but that isn't part of the data sent by the client.
# data=request.data --- {"password": "myPassword123"} | context={"request": request} --- {"request": <HTTP request object>}



class GoogleLoginView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"  # shares the counter with password login: login attempts per IP

    @extend_schema(request=GoogleLoginSerializer, responses=UserResponseSerializer)
    def post(self, request):
        enforce_csrf(request)  # login CSRF, same as MyTokenObtainPairView
        serializer = GoogleLoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = get_or_create_google_user(serializer.validated_data["credential"])
        if not user.is_active:
            return Response({"detail": "Account is disabled."}, status=status.HTTP_403_FORBIDDEN)

        refresh = RefreshToken.for_user(user)
        response = Response({"user": UserSerializer(user, context={"request": request}).data})
        return set_auth_cookies(response, refresh.access_token, refresh)



class VerifyEmailView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(request=VerifyEmailSerializer, responses=DetailResponseSerializer)
    def post(self, request):
        serializer = VerifyEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = serializer.validated_data["user"]
        if user.email_verified_at is None:
            user.email_verified_at = timezone.now()
            user.save(update_fields=["email_verified_at", "updated_at"])
        return Response({"detail": "Email verified."})



class ResendVerificationEmailView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle] 
    throttle_scope = "email_verification"

    @extend_schema(request=None, responses={200: DetailResponseSerializer, 503: EMAIL_NOT_SENT_RESPONSE})
    def post(self, request):
        if request.user.email_verified_at is not None:
            return Response({"detail": "Email already verified."}, status=status.HTTP_400_BAD_REQUEST)

        send_or_503(send_verification_email, request.user)
        return Response({"detail": "Verification email sent."})



class PasswordResetRequestView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle, PasswordResetEmailThrottle]  # per IP and per target email
    throttle_scope = "password_reset"

    @extend_schema(request=PasswordResetRequestSerializer, responses=DetailResponseSerializer)
    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = User.objects.filter(
            email__iexact=serializer.validated_data["email"], is_active=True
        ).first()

        if user:
            try:
                send_password_reset_email(user)
            except Exception:
                logger.exception("Password reset email failed for user %s", user.pk)

        return Response(
            {"detail": "If an account with this email exists, a reset link was sent."}
        )



class PasswordResetConfirmView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(request=PasswordResetConfirmSerializer, responses=DetailResponseSerializer)
    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        reset_password(serializer.validated_data["user"], serializer.validated_data["password"])
        return Response({"detail": "Password has been reset."})



class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_change"

    @extend_schema(request=ChangePasswordSerializer, responses=DetailResponseSerializer)
    def post(self, request):
        if not request.user.has_usable_password():
            return Response(
                {"detail": "Your account uses Google sign-in. Use password reset to set a password."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = ChangePasswordSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)

        # Every existing session is logged out; this browser gets a fresh pair in its cookies.
        tokens = change_password(request.user, serializer.validated_data["new_password"])

        response = Response({"detail": "Password changed."})
        return set_auth_cookies(response, tokens["access"], tokens["refresh"])



class AccountDeletionRequestView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_deletion"

    @extend_schema(request=None, responses={200: DetailResponseSerializer, 503: EMAIL_NOT_SENT_RESPONSE})
    def post(self, request):
        if request.user.is_staff:  # same rule as DELETE /me/: an administrator removes staff accounts
            return Response(
                {"detail": "Staff accounts are managed by an administrator."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if request.user.has_usable_password():
            return Response(
                {"detail": "Confirm deletion with your password instead."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        send_or_503(send_account_deletion_email, request.user)
        return Response({"detail": "A confirmation link was sent to your email."})


class AccountDeletionConfirmView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(request=AccountDeletionConfirmSerializer, responses={204: None})
    def post(self, request):
        serializer = AccountDeletionConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        delete_account(serializer.validated_data["user"])
        # The link may be opened on another device; clearing cookies there is harmless.
        return clear_auth_cookies(Response(status=status.HTTP_204_NO_CONTENT))



class AddressViewSet(ModelViewSet):
    serializer_class = AddressSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):  # API docs generation, no real user
            return Address.objects.none()
        return Address.objects.filter(user=self.request.user).order_by(
            "-is_default_shipping", "-is_default_billing", "-created_at"
        )

    @transaction.atomic
    def perform_create(self, serializer):
        has_addresses = Address.objects.filter(user=self.request.user).exists()

        is_default_shipping = serializer.validated_data.get("is_default_shipping")
        is_default_billing = serializer.validated_data.get("is_default_billing")


        if not has_addresses:
            serializer.save(
                user=self.request.user,
                is_default_shipping=True,
                is_default_billing=True,
            )
        else:
            if is_default_billing is True:
                Address.objects.filter(user=self.request.user, is_default_billing=True).update(is_default_billing=False)
            if is_default_shipping is True:
                Address.objects.filter(user=self.request.user, is_default_shipping=True).update(is_default_shipping=False)
            serializer.save(user=self.request.user)

    @transaction.atomic
    def perform_update(self, serializer):

        is_default_shipping = serializer.validated_data.get("is_default_shipping")
        is_default_billing = serializer.validated_data.get("is_default_billing")

        if is_default_billing is True:
            Address.objects.filter(
                user=self.request.user,
                is_default_billing=True,
            ).exclude(pk=serializer.instance.pk).update(
                is_default_billing=False
            )

        if is_default_shipping is True:
            Address.objects.filter(
                user=self.request.user,
                is_default_shipping=True,
            ).exclude(pk=serializer.instance.pk).update(
                is_default_shipping=False
            )

        serializer.save()