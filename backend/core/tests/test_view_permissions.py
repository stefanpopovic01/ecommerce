"""
Every API endpoint states who may use it, and the public ones are exactly the list below.

DRF's default permission (settings DEFAULT_PERMISSION_CLASSES) is now IsAuthenticated,
so a view that forgets permission_classes is no longer public. These tests go further:
a view that relies on the default fails, and so does any change to what's public,
so making an endpoint public is always a deliberate edit to PUBLIC below.
"""
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.permissions import AllowAny
from rest_framework.views import APIView

# (url name, view class) of everything anyone may call without logging in.
PUBLIC = {
    # Accounts: getting in, and the links from emails.
    ("csrf_token", "CsrfTokenView"),
    ("auth_register", "RegisterView"),
    ("token_obtain_pair", "MyTokenObtainPairView"),
    ("token_refresh", "CookieTokenRefreshView"),
    ("logout", "LogoutView"),
    ("google_login", "GoogleLoginView"),
    ("verify_email", "VerifyEmailView"),
    ("password_reset", "PasswordResetRequestView"),
    ("password_reset_confirm", "PasswordResetConfirmView"),
    ("account_deletion_confirm", "AccountDeletionConfirmView"),
    # The shop window.
    ("category_tree", "CategoryTreeView"),
    ("category_detail", "CategoryDetailView"),
    ("collection_list", "CollectionListView"),
    ("collection_detail", "CollectionDetailView"),
    ("product_list", "ProductListView"),
    ("product_detail", "ProductDetailView"),
    ("sitemap", "SitemapView"),
    ("shipping_methods", "ShippingMethodListView"),
    # Guests buy too: the cart token or the signed order link is their key.
    ("cart", "CartView"),
    ("cart_items", "CartItemsView"),
    ("cart_item", "CartItemDetailView"),
    ("checkout", "CheckoutView"),
    ("checkout_preview", "CheckoutPreviewView"),
    ("guest_order", "GuestOrderView"),
}


def api_endpoints():
    """(url name, view class, permission classes) for every DRF endpoint, viewset actions included."""
    def walk(patterns):
        for p in patterns:
            if isinstance(p, URLResolver):
                yield from walk(p.url_patterns)
            elif isinstance(p, URLPattern):
                cls = getattr(p.callback, "cls", None)
                if cls is not None and issubclass(cls, APIView):
                    # @action(permission_classes=...) arrives in initkwargs, the rest from the class.
                    initkwargs = getattr(p.callback, "initkwargs", {})
                    yield p.name, cls, initkwargs.get("permission_classes", cls.permission_classes), initkwargs
    return list(walk(get_resolver().url_patterns))


def declares_permissions(cls, initkwargs):
    """True if the view (or an action, or a parent other than APIView) sets permission_classes itself."""
    if "permission_classes" in initkwargs:
        return True
    owner = next(klass for klass in cls.__mro__ if "permission_classes" in vars(klass))
    return owner is not APIView


def is_public(permissions):
    # simplejwt's views set permission_classes = (): nothing to pass, so public.
    return not permissions or any(p is AllowAny for p in permissions)


def test_the_walk_finds_the_api():
    names = {name for name, *_ in api_endpoints()}
    assert {"checkout", "staff-order-list", "me"} <= names


def test_every_view_declares_its_permissions():
    silent = sorted({f"{name} ({cls.__name__})" for name, cls, _, initkwargs in api_endpoints()
                     if not declares_permissions(cls, initkwargs)})
    assert silent == [], "These views rely on the default permission; set permission_classes explicitly."


def test_public_endpoints_are_exactly_the_known_ones():
    public = {(name, cls.__name__) for name, cls, permissions, _ in api_endpoints() if is_public(permissions)}

    assert public - PUBLIC == set(), "New public endpoint: add it to PUBLIC if that's intended."
    assert PUBLIC - public == set(), "No longer public (or renamed): update PUBLIC."


def test_staff_endpoints_all_require_staff():
    from rest_framework.permissions import IsAdminUser

    for name, cls, permissions, _ in api_endpoints():
        if cls.__module__.split(".")[-1] == "staff_views" or name.startswith("staff"):
            assert IsAdminUser in permissions, f"{name} ({cls.__name__}) is a staff endpoint without IsAdminUser"


def test_default_permission_is_logged_in_users_only():
    from rest_framework.permissions import IsAuthenticated
    from rest_framework.settings import api_settings

    assert api_settings.DEFAULT_PERMISSION_CLASSES == [IsAuthenticated]
