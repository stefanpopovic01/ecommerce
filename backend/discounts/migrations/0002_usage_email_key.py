from django.db import migrations, models


def email_key(email):
    """
    A frozen copy of discounts.services.email_key as it was when this migration was
    written. Migrations must not import app code: if that function changes later,
    this migration must still do exactly what it did the first time.
    """
    local, _, domain = email.strip().lower().rpartition("@")
    local = local.split("+", 1)[0]
    if domain in ("gmail.com", "googlemail.com"):
        local = local.replace(".", "")
        domain = "gmail.com"
    return f"{local}@{domain}"


def fill_email_keys(apps, schema_editor):
    DiscountUsage = apps.get_model("discounts", "DiscountUsage")
    usages = list(DiscountUsage.objects.only("pk", "email"))
    for usage in usages:
        usage.email_key = email_key(usage.email)
    DiscountUsage.objects.bulk_update(usages, ["email_key"], batch_size=500)


class Migration(migrations.Migration):

    dependencies = [
        ("discounts", "0001_initial"),
    ]

    operations = [
        # The default only fills existing rows for a moment; the next step writes the real values.
        migrations.AddField(
            model_name="discountusage",
            name="email_key",
            field=models.CharField(default="", max_length=254),
            preserve_default=False,
        ),
        # Going back needs nothing: removing the column (by reversing AddField) is enough.
        migrations.RunPython(fill_email_keys, migrations.RunPython.noop),
        migrations.RemoveIndex(
            model_name="discountusage",
            name="discount_usage_code_email_idx",
        ),
        migrations.AddIndex(
            model_name="discountusage",
            index=models.Index(fields=["discount_code", "email_key"], name="discount_usage_code_key_idx"),
        ),
    ]
