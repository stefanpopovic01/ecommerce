from rest_framework import serializers

from .models import Category


# --- Categories -------------------------------------------------------------

class StaffCategorySerializer(serializers.ModelSerializer):
    parent = serializers.PrimaryKeyRelatedField(
        queryset=Category.objects.all(), allow_null=True, required=False
    )
    product_count = serializers.SerializerMethodField()

    class Meta:
        model = Category
        fields = ["id", "name", "slug", "description", "parent", "sort_order",
                  "product_count", "created_at", "updated_at"]
        read_only_fields = ["id", "created_at", "updated_at"]

    def get_product_count(self, obj) -> int:
        # Annotated on the viewset's queryset; a category created just now has none yet.
        return getattr(obj, "product_count", 0)

    def validate(self, attrs):
        # On PATCH, fields not sent keep their current value.
        name = attrs.get("name", getattr(self.instance, "name", None))
        parent = attrs.get("parent", getattr(self.instance, "parent", None))

        # 1. No loops: a category can't be its own parent or sit under its own descendant.
        if self.instance and parent:
            ancestor = parent
            while ancestor is not None:
                if ancestor.pk == self.instance.pk:
                    raise serializers.ValidationError(
                        {"parent": "A category can't be moved under itself or one of its subcategories."}
                    )
                ancestor = ancestor.parent

        # 2. Name unique within the same parent, ignoring case. The database enforces it too,
        #    but checking here gives a clean 400 instead of an IntegrityError (500).
        siblings = Category.objects.filter(parent=parent, name__iexact=name)
        if self.instance:
            siblings = siblings.exclude(pk=self.instance.pk)
        if siblings.exists():
            raise serializers.ValidationError(
                {"name": "A category with this name already exists at this level."}
            )

        return attrs