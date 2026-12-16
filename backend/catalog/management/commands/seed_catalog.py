"""
Fill an empty database with the starter catalog from catalog/seed_data.py.

    python manage.py seed_catalog           # seed; refuses if there is already any product
    python manage.py seed_catalog --reset   # delete the catalog first, then seed (DEBUG only)

Safe on production: without --reset it only adds, and only to a shop with no products,
so the first run fills a fresh database and every later run stops without touching anything.
--reset deletes, so it refuses to run when DEBUG is False.
"""
from decimal import Decimal

import cloudinary.uploader
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from catalog import seed_data
from catalog.models import Category, Collection, CollectionProduct, Product, ProductImage, StockMovement
from catalog.services import create_product
from catalog.staff_serializers import IMAGE_FOLDER


class Command(BaseCommand):
    help = "Fill an empty database with the starter catalog."

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true",
                            help="Delete the existing catalog first (refused when DEBUG is False).")

    def handle(self, *args, **options):
        reset = options["reset"]
        if reset and not settings.DEBUG:
            raise CommandError("Refusing to delete the catalog with DEBUG=False (production?).")

        if not reset and Product.objects.exists():
            self.stdout.write(self.style.WARNING(
                "The shop already has products, so nothing was added. Use --reset (development only) to start over."
            ))
            return

        # Uploads first, outside the transaction: a slow network call shouldn't hold the
        # database open, and if one fails we stop before deleting or writing anything.
        images = self.upload_images()

        # Reset and seed in one transaction: if seeding fails, the old catalog comes back.
        with transaction.atomic():
            if reset:
                self.reset()
            self.create_shipping_methods()
            categories = self.create_categories(images)
            for data in seed_data.PRODUCTS:
                self.create_product(data, categories, images)
            self.create_collections()

        self.stdout.write(self.style.SUCCESS(
            f"Seeded {Category.objects.count()} categories, {Product.objects.count()} products, "
            f"{ProductImage.objects.count()} images and {Collection.objects.count()} collections."
        ))

    def upload_images(self):
        """Upload every photo (products and categories) to Cloudinary; returns {photo id: Cloudinary public_id}."""
        photos = [(photo_id, url) for product in seed_data.PRODUCTS
                  for photo_id, url, _author, _alt in product["images"]]
        photos += [(photo_id, url) for photo_id, url, _author in seed_data.CATEGORY_IMAGES.values()]

        uploaded = {}
        for photo_id, url in photos:
            try:
                # A fixed public_id plus overwrite=False: running the seed again (after --reset,
                # or on another database) reuses the file instead of uploading a copy.
                result = cloudinary.uploader.upload(
                    url, folder=IMAGE_FOLDER, public_id=f"seed-{photo_id}",
                    overwrite=False, unique_filename=False,
                )
            except Exception as exc:  # the SDK raises its own errors and plain network ones
                raise CommandError(f"Uploading photo {photo_id} failed, nothing was added: {exc}") from exc
            uploaded[photo_id] = result["public_id"]
        self.stdout.write(f"Uploaded {len(uploaded)} photos to Cloudinary.")
        return uploaded

    def create_product(self, data, categories, images):
        product = create_product(
            name=data["name"], slug=data["slug"], description=data["description"],
            category=categories[data["category"]],
            status=data.get("status", Product.Status.ACTIVE),
            attributes=data["attributes"], variants=data["variants"],
        )
        for position, (photo_id, _url, _author, alt) in enumerate(data["images"]):
            ProductImage.objects.create(product=product, image=images[photo_id],
                                        alt_text=alt, sort_order=position)

    def create_categories(self, images):
        by_slug = {}
        for sort, ((name, slug), children) in enumerate(seed_data.CATEGORIES.items()):
            image = None
            if slug in seed_data.CATEGORY_IMAGES:
                photo_id, _url, _author = seed_data.CATEGORY_IMAGES[slug]
                image = images[photo_id]
            parent = Category.objects.create(name=name, slug=slug, sort_order=sort * 10, image=image)
            by_slug[slug] = parent
            for child_sort, (child_name, child_slug) in enumerate(children):
                by_slug[child_slug] = Category.objects.create(
                    name=child_name, slug=child_slug, parent=parent, sort_order=child_sort * 10,
                )
        return by_slug

    def create_collections(self):
        for sort, (slug, data) in enumerate(seed_data.COLLECTIONS.items()):
            collection = Collection.objects.create(
                name=data["name"], slug=slug, description=data["description"],
                show_on_home=data.get("show_on_home", False), sort_order=sort * 10,
            )
            for position, product_slug in enumerate(data["products"]):
                CollectionProduct.objects.create(collection=collection, sort_order=position,
                                                 product=Product.objects.get(slug=product_slug))

    def create_shipping_methods(self):
        """Two defaults every shop starts with; staff change them in the dashboard."""
        from shipping.models import ShippingMethod

        if ShippingMethod.objects.exists():
            return
        ShippingMethod.objects.create(name="Dostava na adresu", estimated_days_min=2, estimated_days_max=3,
                                      price=Decimal("450.00"), free_over=Decimal("5000.00"), sort_order=1)
        ShippingMethod.objects.create(name="Lično preuzimanje", description="U radnji, radnim danima 9–17h",
                                      price=Decimal("0.00"), requires_address=False, sort_order=2)
        self.stdout.write("Created default shipping methods.")

    def reset(self):
        """Delete the catalog. Photos stay on Cloudinary and are reused by the next seed."""
        # Order matters: stock movements PROTECT variants, and categories PROTECT their children.
        StockMovement.objects.all().delete()
        Collection.objects.all().delete()  # cascades to its product links
        ProductImage.objects.all().delete()
        Product.objects.all().delete()  # cascades to variants and inventory
        Category.objects.filter(parent__isnull=False).delete()
        Category.objects.all().delete()
        self.stdout.write("Deleted existing catalog.")
