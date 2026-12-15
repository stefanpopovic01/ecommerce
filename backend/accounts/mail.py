"""
Sending an account email in the middle of a request, where nothing was saved first:
resend verification, the deletion link, and the staff actions that send a reset or a
verification email.

If the mail server fails, the customer or staff member gets a 503 "try again", not a
500: nothing is wrong with the request or the code, and retrying works once the mail
server is back. (Emails that follow a save, like the one after registering, go through
on_commit(..., robust=True) instead, and the request succeeds without them.)
"""
import logging

from drf_spectacular.utils import OpenApiResponse
from rest_framework import status
from rest_framework.exceptions import APIException

logger = logging.getLogger(__name__)


class EmailNotSent(APIException):
    """503 with the API's usual refusal body, {"code": ..., "detail": ...}."""
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_code = "email_not_sent"
    default_detail = "The email could not be sent right now. Try again in a few minutes."

    def __init__(self):
        super().__init__(detail={"code": self.default_code, "detail": self.default_detail})


# For the schema of every view that uses send_or_503.
EMAIL_NOT_SENT_RESPONSE = OpenApiResponse(
    description='{code: "email_not_sent", detail}: the mail server failed. Nothing changed; try again in a few minutes.'
)


def send_or_503(send, user):
    """Call send(user); a mail server failure becomes EmailNotSent.

    Only OSError is caught: refused connections, timeouts, DNS failures and every SMTP
    error (smtplib.SMTPException is an OSError). Anything else is a bug in our code and
    stays a 500, so it isn't disguised as "try again later".
    """
    try:
        send(user)
    except OSError as error:
        # Logged with the traceback, so Sentry still sees it; the user's id, never the address.
        logger.exception("Email %s failed for user %s", send.__name__, user.pk)
        raise EmailNotSent from error
