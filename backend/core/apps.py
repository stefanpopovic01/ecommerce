from django.apps import AppConfig


class CoreConfig(AppConfig):
    """Project-wide pieces (settings checks, privacy, monitoring). No models."""

    name = "core"

    def ready(self):
        from . import checks  # noqa: F401  registers the system checks
