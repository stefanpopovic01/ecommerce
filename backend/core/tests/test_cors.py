"""
CORS: which other origins' JavaScript may read our API responses.

The browser enforces CORS, not the server: the server only answers with
Access-Control-* headers, and the browser decides from them whether the
frontend may send the request (preflight) and read the response. So these
tests check the headers we send back.
"""
import pytest

pytestmark = pytest.mark.django_db

SHOP = "https://www.shop.rs"
EVIL = "https://evil.example"


@pytest.fixture(autouse=True)
def frontend_origins(settings):
    # Set explicitly so a developer's .env can't change these tests.
    settings.CORS_ALLOWED_ORIGINS = [SHOP]


def preflight(client, url, origin, method="POST", headers="content-type,x-csrftoken,x-cart-token,x-order-token"):
    """What the browser sends before a cross-origin JSON POST with our custom headers."""
    return client.options(
        url,
        HTTP_ORIGIN=origin,
        HTTP_ACCESS_CONTROL_REQUEST_METHOD=method,
        HTTP_ACCESS_CONTROL_REQUEST_HEADERS=headers,
    )


def test_preflight_from_our_frontend_is_approved(client):
    response = preflight(client, "/api/cart/items/", SHOP)

    assert response.status_code == 200
    assert response["Access-Control-Allow-Origin"] == SHOP       # the exact origin, never "*"
    assert response["Access-Control-Allow-Credentials"] == "true"
    allowed = response["Access-Control-Allow-Headers"]
    for header in ("content-type", "x-csrftoken", "x-cart-token", "x-order-token", "authorization"):
        assert header in allowed
    assert "POST" in response["Access-Control-Allow-Methods"]


def test_preflight_from_unknown_origin_gets_no_cors_headers(client):
    """Without the headers the browser refuses to send the real request at all."""
    response = preflight(client, "/api/cart/items/", EVIL)

    assert "Access-Control-Allow-Origin" not in response
    assert "Access-Control-Allow-Credentials" not in response


def test_real_request_from_our_frontend_may_be_read(client):
    response = client.get("/api/auth/csrf/", HTTP_ORIGIN=SHOP)

    assert response.status_code == 200
    assert response["Access-Control-Allow-Origin"] == SHOP
    assert response["Access-Control-Allow-Credentials"] == "true"


def test_unknown_origin_cannot_read_the_csrf_token(client):
    """The server still answers (CORS isn't access control on the server), but the
    browser hides the body from evil.example's JavaScript, because there is no
    Access-Control-Allow-Origin. That's what makes returning the token in the body safe."""
    response = client.get("/api/auth/csrf/", HTTP_ORIGIN=EVIL)

    assert "Access-Control-Allow-Origin" not in response


def test_admin_never_gets_cors_headers(client):
    response = client.get("/admin/login/", HTTP_ORIGIN=SHOP)

    assert "Access-Control-Allow-Origin" not in response

