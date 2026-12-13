"""System checks for this project, shown by `python manage.py check --deploy`."""
from django.conf import settings
from django.core.checks import Tags, Warning, register


@register(Tags.security, deploy=True)
def check_admin_url(app_configs, **kwargs):
    """The default admin path is the first thing bots try (see ADMIN_URL in settings)."""
    if settings.ADMIN_URL == "admin/":
        return [
            Warning(
                "ADMIN_URL is still the default 'admin/'.",
                hint="Set ADMIN_URL to a non-obvious path in production, e.g. upravljanje-7k3m/.",
                id="accounts.W001",
            )
        ]
    return []
