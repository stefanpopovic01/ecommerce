from django.conf import settings
from django.db import transaction
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from django.contrib.auth.tokens import default_token_generator
from django.contrib.auth.password_validation import validate_password as django_validate_password

from rest_framework import serializers
# simplejwt's AuthenticationFailed, not DRF's: it puts "code" into the response body,
# so the frontend gets {"detail", "code"} here exactly as from the access token check.
from rest_framework_simplejwt.exceptions import AuthenticationFailed
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenRefreshSerializer
from rest_framework_simplejwt.settings import api_settings as jwt_settings
from rest_framework_simplejwt.utils import get_md5_hash_password

from phonenumber_field.serializerfields import PhoneNumberField
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token

from .models import User, Address
from .services import lock_refresh_token
from .tokens import email_verification_token, account_deletion_token




class RegisterSerializer(serializers.ModelSerializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)
    phone = PhoneNumberField(required=False, allow_blank=True)

    class Meta:
        model = User
        fields = ['first_name', 'last_name', 'email', 'password', 'phone']

    def validate_email(self, value):
        value = value.lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return value

    def validate_password(self, value):
        django_validate_password(value)
        return value

    def create(self, validated_data):
        user = User.objects.create_user(**validated_data)
        return user




class UserSerializer(serializers.ModelSerializer):
    phone = PhoneNumberField(required=False, allow_blank=True)
    has_password = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'first_name', 'last_name', 'email', 'phone', 'email_verified_at', 'created_at', 'updated_at', 'has_password']
        read_only_fields = ["id", "email", "email_verified_at", "created_at", "updated_at"]

    def get_has_password(self, obj) -> bool:
        return obj.has_usable_password()



class MyTokenObtainPairSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        data = super().validate(attrs)
        data['user'] = UserSerializer(self.user, context={'request': self.context.get('request')}).data
        return data

    

class RevokeCheckingTokenRefreshSerializer(TokenRefreshSerializer):
    """simplejwt's refresh, plus the password fingerprint check (CHECK_REVOKE_TOKEN).

    simplejwt checks the fingerprint on normal requests but not here. After a
    password change or reset that doesn't matter (we blacklist the refresh
    tokens), but when Django re-hashes a password on login (a new Django version
    with more PBKDF2 iterations), other devices' refresh tokens are not
    blacklisted. Without this check they would get a new access token carrying
    the old fingerprint, which is rejected at once: a 401 -> refresh -> 401 loop
    instead of a clean "logged out". Checked before rotating, so a refused token
    is not blacklisted and no new one is issued.

    The whole refresh runs in one transaction with the token's row locked (see
    lock_refresh_token): the same token sent twice at once rotates only once.
    """

    def validate(self, attrs):
        with transaction.atomic():
            refresh = self.token_class(attrs["refresh"])  # signature, expiry, blacklist; TokenError -> 401 in the view
            lock_refresh_token(refresh)

            user_id = refresh.payload.get(jwt_settings.USER_ID_CLAIM)
            user = User.objects.filter(**{jwt_settings.USER_ID_FIELD: user_id}).first()
            if user is None:
                raise AuthenticationFailed("No active account found for the given token.", code="no_active_account")
            if refresh.get(jwt_settings.REVOKE_TOKEN_CLAIM) != get_md5_hash_password(user.password):
                raise AuthenticationFailed("The user's password has been changed.", code="password_changed")

            return super().validate(attrs)                # blacklists the old token, issues the new one



class DeleteAccountSerializer(serializers.Serializer):
    password = serializers.CharField(write_only=True)

    def validate_password(self, value):
        user = self.context["request"].user
        if not user.check_password(value):
            raise serializers.ValidationError("Incorrect password.")
        return value



class GoogleLoginSerializer(serializers.Serializer):
    credential = serializers.CharField()

    def validate_credential(self, value):
        try:
            payload = id_token.verify_oauth2_token(
                value, google_requests.Request(), settings.GOOGLE_CLIENT_ID
            )
        except ValueError:
            raise serializers.ValidationError("Invalid Google token.")

        if not payload.get("email_verified"):
            raise serializers.ValidationError("Google email is not verified.")

        return payload



class VerifyEmailSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()

    def validate(self, attrs):
        try:
            user_id = force_str(urlsafe_base64_decode(attrs["uid"]))
            user = User.objects.get(pk=user_id)
        except (TypeError, ValueError, OverflowError, User.DoesNotExist, DjangoValidationError):
            raise serializers.ValidationError("Invalid verification link.")

        # Already verified: treat as success (user clicked the link twice)
        if user.email_verified_at is not None:
            return {"user": user}

        if not email_verification_token.check_token(user, attrs["token"]):
            raise serializers.ValidationError("Invalid or expired verification link.")

        return {"user": user}



class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()



class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()
    password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        try:
            user_id = force_str(urlsafe_base64_decode(attrs["uid"]))
            user = User.objects.get(pk=user_id, is_active=True)
        except (TypeError, ValueError, OverflowError, User.DoesNotExist, DjangoValidationError):
            raise serializers.ValidationError("Invalid or expired reset link.")

        if not default_token_generator.check_token(user, attrs["token"]):
            raise serializers.ValidationError("Invalid or expired reset link.")

        django_validate_password(attrs["password"], user=user) # Passing user=user to the password validator lets UserAttributeSimilarityValidator reject passwords too similar to the user’s own name or email
        attrs["user"] = user 
        return attrs



class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True)

    def validate_old_password(self, value):
        user = self.context["request"].user 
        if not user.check_password(value):
            raise serializers.ValidationError("Incorrect password.")
        return value

    def validate(self, attrs):
        user = self.context["request"].user 
        if attrs["old_password"] == attrs["new_password"]:
            raise serializers.ValidationError({"new_password": ["New password must be different from the current password."]})

        try:
            django_validate_password(attrs["new_password"], user=user)
        except DjangoValidationError as e:
            raise serializers.ValidationError({"new_password": list(e.messages)})

        return attrs



class AccountDeletionConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()

    def validate(self, attrs):
        try:
            user_id = force_str(urlsafe_base64_decode(attrs["uid"]))
            user = User.objects.get(pk=user_id, is_active=True)
            
        except (TypeError, ValueError, OverflowError, User.DoesNotExist, DjangoValidationError):
            raise serializers.ValidationError("Invalid or expired link.")

        if user.has_usable_password():
            raise serializers.ValidationError("Invalid or expired link.")

        # The request view refuses staff; this covers a link sent before they became staff.
        if user.is_staff:
            raise serializers.ValidationError("Invalid or expired link.")

        if not account_deletion_token.check_token(user, attrs["token"]):
            raise serializers.ValidationError("Invalid or expired link.")

        return {"user": user}   



class AddressSerializer(serializers.ModelSerializer):
    class Meta: 
        model = Address
        fields = ["id", "label", "full_name", "line1", "line2", "city", "state", "postal_code", "country", "phone", "is_default_shipping", "is_default_billing", "created_at", "updated_at"]
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate(self, attrs):
        request = self.context["request"]

        address_count = Address.objects.filter(user=request.user).count()

        if address_count >= 10 and self.instance is None:
            raise serializers.ValidationError(
                {"detail": "You cannot have more than 10 addresses."}
            )

        return attrs



# --- Documentation-only serializers ----------------------------------------
# Some views build their responses by hand, so these serializers only describe
# the response shapes for the API docs.

class DetailResponseSerializer(serializers.Serializer):
    detail = serializers.CharField()


class TokenPairSerializer(serializers.Serializer):
    access = serializers.CharField()
    refresh = serializers.CharField()


class UserResponseSerializer(serializers.Serializer):
    user = UserSerializer()


class RefreshTokenBodySerializer(serializers.Serializer):
    refresh = serializers.CharField(required=False, help_text="Only for clients without cookies.")


class CsrfTokenSerializer(serializers.Serializer):
    csrf_token = serializers.CharField()
