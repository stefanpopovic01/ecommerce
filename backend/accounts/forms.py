from django.core.exceptions import ValidationError
from unfold.forms import AuthenticationForm, UserChangeForm, UserCreationForm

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

    def confirm_login_allowed(self, user):
        super().confirm_login_allowed(user)
        if not user.is_superuser:
            raise ValidationError(
                self.error_messages["invalid_login"],
                code="invalid_login",
                params={"username": self.username_field.verbose_name},
            )
