"""
The data step of migration 0002: existing usages get their email_key filled in.
"""
from importlib import import_module

import pytest
from django.apps import apps

from discounts.models import DiscountCode, DiscountUsage
from discounts.tests.test_validation import use

pytestmark = pytest.mark.django_db

migration = import_module("discounts.migrations.0002_usage_email_key")


def test_fill_email_keys_covers_existing_usages():
    once = DiscountCode.objects.create(code="ZIMA10", type="percentage", value=10)
    use(once, "m.arko+popust@gmail.com")
    use(once, "ana.b@example.com")
    DiscountUsage.objects.update(email_key="")                          # as the AddField default leaves them

    migration.fill_email_keys(apps, schema_editor=None)

    assert sorted(DiscountUsage.objects.values_list("email_key", flat=True)) == \
        ["ana.b@example.com", "marko@gmail.com"]
