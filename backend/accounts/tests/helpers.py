import re
import uuid

from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework.test import APIClient

LINK_RE = re.compile(r"uid=([^&\s]+)&token=([^\s]+)")

# uids a link can arrive with after being cut, edited or made up. Each must be a 400 with the same
# message as any other bad link, never a 500 or Django's own "is not a valid UUID".
BROKEN_UIDS = [
    "not-base64!!",                                        # doesn't decode
    urlsafe_base64_encode(force_bytes("123")),             # decodes, but isn't a UUID
    urlsafe_base64_encode(force_bytes(uuid.uuid4())),      # a UUID nobody has
]


def uid_and_token(message):
    """Pull uid and token out of the link in an email, like the frontend page would."""
    match = LINK_RE.search(message.body)
    assert match, f"No uid/token link found in email body:\n{message.body}"
    return match.group(1), match.group(2)


def refresh_works(refresh_token):
    """True if the refresh token can still be used to get a new access token."""
    response = APIClient().post("/api/auth/token/refresh/", {"refresh": refresh_token}, format="json")
    return response.status_code == 200
