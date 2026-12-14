from django.core.exceptions import ValidationError
from unfold.forms import AuthenticationForm, UserChangeForm, UserCreationForm

from . import login_limits
from .throttles import AdminLoginThrottle

from .models import User



class CustomUserCreationForm(UserCreationForm):
    class Meta:
        model = User
        fields = ("email", "first_name", "last_name")



class CustomUserChangeForm(UserChangeForm):
    class Meta:
        model = User
        fields = ("email", "first_name", "last_name", "phone")



class SuperuserAdminLoginForm(AuthenticationForm):
    """Admin login for superusers only (set as unfold's login form in settings.UNFOLD).

    Django's admin login accepts anyone with is_staff, and our dashboard staff
    have is_staff (the staff API's IsAdminUser needs it). Without this form a
    staff member with the right password would get an admin session and only
    then be bounced by has_permission. The error is the same as for a wrong
    password, so the admin login doesn't confirm that a staff password is correct.
    """

    def clean(self):
        # Both limits before checking the password, so a throttled attempt can't test a guess.
        # The failed-login count per email is shared with the API login (accounts/login_limits.py).
        email = self.cleaned_data.get("username")
        if (self.request is not None and not AdminLoginThrottle().allow_request(self.request, None)) \
                or login_limits.is_blocked(email):
            raise ValidationError("Too many login attempts. Try again later.", code="throttled")
        try:
            return super().clean()
        except ValidationError:
            # Every refusal counts, a staff member's right password too: the form gives them the
            # same error as a wrong password, and counting them differently would let the limit tell.
            login_limits.record_failure(email)
            raise

    def confirm_login_allowed(self, user):
        super().confirm_login_allowed(user)
        if not user.is_superuser:
            raise ValidationError(
                self.error_messages["invalid_login"],
                code="invalid_login",
                params={"username": self.username_field.verbose_name},
            )
