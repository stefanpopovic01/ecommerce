import os
from pathlib import Path
from datetime import timedelta

import environ
from corsheaders.defaults import default_headers
import cloudinary

BASE_DIR = Path(__file__).resolve().parent.parent

env = environ.Env()
environ.Env.read_env(BASE_DIR / ".env")

# Every environment-dependent value comes from the environment, and the
# defaults are the production-safe ones: a forgotten variable means "safe but
# maybe inconvenient", never "debug mode in production". Local development turns
# the comfortable things back on in .env (DEBUG=True, COOKIE_SECURE=False).
# Every variable is listed and explained in .env.example.


def required(name, hint="See .env.example."):
    """A variable the app can't run without: stop at startup if it's missing or empty.

    ValueError, not django-environ's ImproperlyConfigured: manage.py swallows
    ImproperlyConfigured raised while loading settings and carries on with empty
    settings, so "check" would report no issues for a server that can't work.
    """
    value = env(name, default="")
    if not value:
        raise ValueError(f"{name} is not set. {hint}")
    return value


# Signs password reset links, guest order links, admin sessions and JWTs.
# Never the key that used to be hardcoded here: it is in the git history.
SECRET_KEY = required(
    "SECRET_KEY", hint="Generate one: python -c 'import secrets; print(secrets.token_urlsafe(50))'"
)

# Rotation: put the new key in SECRET_KEY and the old one here, so links and
# sessions signed with the old key keep working; remove it after a while.
# simplejwt ignores fallbacks: rotating the key logs everyone out of the API.
SECRET_KEY_FALLBACKS = env.list("SECRET_KEY_FALLBACKS", default=[])

DEBUG = env.bool("DEBUG", default=False)

# The API's own host name(s), e.g. api.shop.rs. With DEBUG=True and an empty
# list, Django allows localhost by itself.
ALLOWED_HOSTS = env.list("ALLOWED_HOSTS", default=[])

# The Cloudinary SDK reads CLOUDINARY_URL from the environment once, at `import cloudinary`,
# which runs above, before .env is read. config(cloudinary_url=...) doesn't parse the URL
# (it would just store it under that name), so put it in the environment and re-read.
os.environ["CLOUDINARY_URL"] = required("CLOUDINARY_URL")
cloudinary.reset_config()
cloudinary.config(secure=True)

# Application definition

INSTALLED_APPS = [
    "unfold",
    "unfold.contrib.filters", 
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'django.contrib.postgres',  # the unaccent lookup for product search (catalog/views.py)
    'rest_framework',
    "corsheaders",
    "phonenumber_field",
    "rest_framework_simplejwt.token_blacklist",
    "django_filters",
    "django_countries",
    "drf_spectacular",
    'accounts',
    "catalog",
    "cart",
    "shipping",
    "orders",
    "discounts",
    "core",
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    "corsheaders.middleware.CorsMiddleware",  # before CommonMiddleware, so a preflight is answered before any redirect
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'core.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'core.wsgi.application'


# Database
# https://docs.djangoproject.com/en/6.1/ref/settings/#databases

DATABASES = {
    "default": env.db_url_config(required("DATABASE_URL")),
}

# Password validation
# https://docs.djangoproject.com/en/6.1/ref/settings/#auth-password-validators

AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]


# Internationalization
# https://docs.djangoproject.com/en/6.1/topics/i18n/

LANGUAGE_CODE = 'en-us'

# The shop's own time zone: what "today" means in the staff date filters, how a time sent
# without an offset is read (discount start/end), what the admin shows. A zone name, not
# "+01:00", so summer time is handled. The database still stores everything in UTC.
TIME_ZONE = env("TIME_ZONE", default="Europe/Belgrade")

USE_I18N = True

USE_TZ = True


# Static files (CSS, JavaScript, Images)
# https://docs.djangoproject.com/en/6.1/howto/static-files/

STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / "staticfiles"  # collectstatic puts the admin's CSS/JS here (gitignored)


# Logging: everything to stderr (the server, systemd or Docker, collects it),
# through RedactingFilter so emails, phones, JWTs and guest order tokens never
# reach a log line, tracebacks included (core/privacy.py).
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "filters": {"redact": {"()": "core.privacy.RedactingFilter"}},
    "formatters": {"plain": {"format": "%(asctime)s %(levelname)s %(name)s: %(message)s"}},
    "handlers": {
        "console": {"class": "logging.StreamHandler", "formatter": "plain", "filters": ["redact"]},
    },
    "root": {"handlers": ["console"], "level": env("LOG_LEVEL", default="INFO")},
    "loggers": {
        # Replaces Django's own handlers (an unfiltered console and mail_admins):
        # Django's messages go to the root handler above, redacted like ours.
        "django": {"handlers": [], "level": "INFO", "propagate": True},
    },
}

# Error monitoring: Sentry or GlitchTip, only when SENTRY_DSN is set (never in
# development or tests). What is and isn't sent: core/monitoring.py.
SENTRY_DSN = env("SENTRY_DSN", default="")
if SENTRY_DSN:
    from core.monitoring import init_sentry

    init_sentry(
        dsn=SENTRY_DSN,
        environment=env("SENTRY_ENVIRONMENT", default="production"),
        traces_sample_rate=env.float("SENTRY_TRACES_SAMPLE_RATE", default=0.0),  # performance tracing off
    )


# Cache: throttle counters live here. It must be shared by all worker
# processes, or each process counts on its own (4 workers = 4x the limit) and
# a restart resets the counts. The database cache needs no extra service; create
# its table once per database: python manage.py createcachetable.
# Redis later: CACHE_URL=redis://...
CACHES = {"default": env.cache("CACHE_URL", default="dbcache://django_cache")}


# Email
# https://docs.djangoproject.com/en/6.1/topics/email/#topic-email-configuration

# EMAIL_BACKEND=console prints emails to the terminal instead of sending them:
# for local development, so trying registration needs no real mailbox. Anything
# else (the default) sends through the SMTP server below, which must then be set.
if env("EMAIL_BACKEND", default="smtp") == "console":
    MAILERS = {"default": {"BACKEND": "django.core.mail.backends.console.EmailBackend"}}
else:
    MAILERS = {
        "default": {
            "BACKEND": "django.core.mail.backends.smtp.EmailBackend",
            "OPTIONS": {
                # The client's transactional provider (Brevo, Postmark, SES...), STARTTLS on 587.
                "host": required("EMAIL_HOST"),
                "port": env.int("EMAIL_PORT", default=587),
                "use_tls": True,
                "username": required("EMAIL_HOST_USER"),
                "password": required("EMAIL_HOST_PASSWORD"),
                "timeout": 10,
            },
        },
    }

# The sender customers see, e.g. "Prodavnica <prodaja@shop.rs>". Needed in
# console mode too: it's part of every email.
DEFAULT_FROM_EMAIL = required("DEFAULT_FROM_EMAIL")

REST_FRAMEWORK = {
    # JSON only: an HTML form on another site can send form data without a CORS
    # preflight, but not JSON. Nothing here accepts files (images go straight to Cloudinary).
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "TEST_REQUEST_DEFAULT_FORMAT": "json",
    'DEFAULT_AUTHENTICATION_CLASSES': (
        "accounts.authentication.CookieJWTAuthentication",
    ),
    # Safety net: every view sets its own permission_classes (core/tests/test_view_permissions.py
    # checks that). A view that ever forgets them is for logged-in users, not for everyone.
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    # Per IP for visitors, per user once logged in. Not stricter than this on
    # purpose: Serbian mobile networks put many customers behind one public IP
    # (carrier-grade NAT), and a tight per-IP limit would lock out real buyers.
    "DEFAULT_THROTTLE_RATES": {
        "login": "10/min",                 # password and Google login share it
        "login_failures": "10/hour",       # per email, across IPs; only failures count (accounts/login_limits.py)
        "token_refresh": "30/min",         # normal use: one refresh per 10 minutes per tab
        "register": "10/hour",
        "password_reset": "5/hour",        # per IP...
        "password_reset_email": "3/hour",  # ...and per target email, so nobody floods one inbox
        "email_verification": "3/hour",    # per user
        "password_change": "5/hour",       # per user: limits guessing the old password with a stolen session
        "account_deletion": "3/hour",      # per user: the deletion link and DELETE /me/ (password check)
        "admin_login": "10/hour",          # Django admin login form (accounts/forms.py), per IP
        "cart": "120/min",
        "checkout": "30/hour",             # placed orders; with the open-order limit below, against fake COD orders
        "checkout_preview": "30/min",      # protects discount codes from guessing
    },
    # How many proxies in front of the app add themselves to X-Forwarded-For.
    # 0 = ignore that header and use the connection's address: a client can
    # write anything into X-Forwarded-For, and if it were trusted, a new fake IP
    # per request would escape every visitor limit. Behind exactly one proxy you
    # control (nginx), set 1: DRF then takes the address that proxy appended.
    "NUM_PROXIES": env.int("NUM_PROXIES", default=0),
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    'PAGE_SIZE': 25,
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
}

if not DEBUG:
    # No browsable API (HTML pages with forms) in production: JSON only.
    REST_FRAMEWORK["DEFAULT_RENDERER_CLASSES"] = ["rest_framework.renderers.JSONRenderer"]

SPECTACULAR_SETTINGS = {
    "TITLE": "Shop API",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "ENUM_NAME_OVERRIDES": {
        "ProductStatusEnum": "catalog.models.Product.Status",
        "OrderStatusEnum": "orders.models.Order.Status",
        # Both are "payment status" by field name; without names of their own, one silently
        # took the other's values (orders/tests/test_schema.py).
        "PaymentStatusEnum": "orders.models.Order.PaymentStatus",
        "PaymentRecordStatusEnum": "orders.models.Payment.Status",
    },
}

# Against fake cash-on-delivery orders: checkout needs no payment and takes stock
# off the shelf at once, so a script could otherwise "buy" the whole shop.
# Staff confirm new orders by phone; until then an order is "pending".
# A customer (same email, phone or account) can have this many pending orders...
CHECKOUT_MAX_OPEN_ORDERS = env.int("CHECKOUT_MAX_OPEN_ORDERS", default=3)
# ...and buy at most this many units of one product variant per order.
CART_MAX_QUANTITY_PER_LINE = env.int("CART_MAX_QUANTITY_PER_LINE", default=10)

AUTH_USER_MODEL = "accounts.User"
PHONENUMBER_DEFAULT_REGION = "RS"

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=10),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=14),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    # Every token carries a fingerprint of the user's stored password hash; a
    # password change or reset makes all earlier tokens (access ones too) invalid
    # at once. Refresh checks it in RevokeCheckingTokenRefreshSerializer.
    "CHECK_REVOKE_TOKEN": True,
}

# Login cookies (accounts/cookies.py sets them, accounts/authentication.py reads them).
# HttpOnly: JavaScript can't read them. SameSite=Lax: not sent on cross-site POSTs.
# COOKIE_SECURE=False only for local development over plain http.
# COOKIE_DOMAIN unset = host-only: only the API's own host receives the cookies.
COOKIE_SECURE = env.bool("COOKIE_SECURE", default=True)
COOKIE_DOMAIN = env("COOKIE_DOMAIN", default=None)

AUTH_COOKIE_ACCESS = "access_token"
AUTH_COOKIE_REFRESH = "refresh_token"
AUTH_COOKIE_ACCESS_PATH = "/api/"
AUTH_COOKIE_REFRESH_PATH = "/api/auth/token/"  # only refresh and logout live under it
AUTH_COOKIE_SAMESITE = "Lax"

# CSRF: the frontend gets the token from GET /api/auth/csrf/ and sends it back
# in the X-CSRFToken header. The csrftoken cookie is not HttpOnly by design.
CSRF_COOKIE_SECURE = COOKIE_SECURE
CSRF_COOKIE_DOMAIN = COOKIE_DOMAIN
CSRF_COOKIE_SAMESITE = "Lax"

# The admin's login session (the API doesn't use sessions).
SESSION_COOKIE_SECURE = COOKIE_SECURE

# --- HTTPS -------------------------------------------------------------------

# Plain http requests are redirected to https outside development.
SECURE_SSL_REDIRECT = not DEBUG

# Behind a proxy (nginx, a load balancer) Django only sees the proxy's plain
# http, and the redirect above would loop forever. This makes Django trust the
# proxy's X-Forwarded-Proto header. Only safe when the proxy always sets that
# header itself: otherwise any client could send "X-Forwarded-Proto: https".
# So it is off unless explicitly turned on for a server where that's known.
if env.bool("BEHIND_HTTPS_PROXY", default=False):
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

# HSTS: browsers remember "https only for this host" for this many seconds, and
# can't fall back to http if HTTPS ever breaks. Start with 1 hour; raise to a
# year (31536000) once HTTPS is confirmed working after launch.
SECURE_HSTS_SECONDS = env.int("SECURE_HSTS_SECONDS", default=0 if DEBUG else 3600)
# Covers only subdomains of the API's own host (*.api.shop.rs), not the
# client's other *.shop.rs sites, because the header is sent by api.shop.rs.
SECURE_HSTS_INCLUDE_SUBDOMAINS = True

SILENCED_SYSTEM_CHECKS = [
    # HSTS preload (browsers' built-in https list) is decided for the whole
    # domain (shop.rs) by whoever owns it; an API on a subdomain must not set it.
    "security.W021",
]

# Our own frontends (storefront and staff dashboard), e.g.
# FRONTEND_ORIGINS=https://www.shop.rs,https://admin.shop.rs
# One list feeds both CSRF and CORS: different questions ("who may send us
# writes", "who may read our responses"), same answer here, and two variables
# would drift apart on some server.
FRONTEND_ORIGINS = env.list("FRONTEND_ORIGINS", default=[])
CSRF_TRUSTED_ORIGINS = FRONTEND_ORIGINS

# CORS (django-cors-headers): which other origins' JavaScript may read our
# responses. Exact origins only, never a wildcard. Credentials: the browser may
# send our cookies with cross-origin requests and let the frontend read the answer.
CORS_ALLOWED_ORIGINS = FRONTEND_ORIGINS
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_HEADERS = (*default_headers, "x-cart-token", "x-order-token")  # defaults include x-csrftoken, content-type, authorization
CORS_URLS_REGEX = r"^/api/.*$"  # the API only, never the admin

GOOGLE_CLIENT_ID = required("GOOGLE_CLIENT_ID")

# Where the links in emails point (verify email, password reset, account
# deletion, guest orders; DASHBOARD_URL for the staff set-password link). No
# default: a forgotten value would quietly send customers links to localhost.
FRONTEND_URL = required("FRONTEND_URL").rstrip("/")
DASHBOARD_URL = required("DASHBOARD_URL").rstrip("/")

# Django admin (developer only). A non-obvious path keeps bots and scanners,
# which try /admin/ on every site, away from the login form. Not real
# protection on its own: that is "superusers only" (accounts/admin.py, accounts/forms.py).
ADMIN_URL = env("ADMIN_URL", default="admin/")  # production: e.g. upravljanje-7k3m/
if not ADMIN_URL.endswith("/") or ADMIN_URL.startswith("/"):
    # ValueError, not ImproperlyConfigured: manage.py swallows ImproperlyConfigured
    # raised while loading settings and carries on with empty settings, which hides
    # this message ("check" even reports no issues).
    raise ValueError('ADMIN_URL must look like "something/": no leading slash, one trailing slash.')

UNFOLD = {
    "LOGIN": {"form": "accounts.forms.SuperuserAdminLoginForm"},
}

ASSIGNABLE_STAFF_GROUPS = ["Administrator", "Katalog", "Magacin", "Podrška"]