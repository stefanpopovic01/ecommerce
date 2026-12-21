"""
Turns on PostgreSQL's unaccent extension, for product search without diacritics
(search_fields in catalog/views.py).

unaccent is a "trusted" extension (PostgreSQL 13+): the database's owner can turn it on
without being a superuser, which is the case on managed databases (Neon, Supabase, RDS).
If the extension already exists, this does nothing.
"""
from django.contrib.postgres.operations import UnaccentExtension
from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("catalog", "0008_category_image"),
    ]

    operations = [
        UnaccentExtension(),
    ]
