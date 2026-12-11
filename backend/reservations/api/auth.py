import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed

from reservations.models import AuthToken


def hash_key(key):
    return hashlib.sha256(key.encode('utf-8')).hexdigest()


def issue_token(user):
    """Create a new opaque token for the user and return the raw key.

    Only the SHA-256 hash is stored. Expired tokens for this user are removed.
    """
    key = secrets.token_hex(32)
    now = timezone.now()
    AuthToken.objects.filter(user=user, expires_at__lte=now).delete()
    AuthToken.objects.create(
        user=user,
        key_hash=hash_key(key),
        expires_at=now + timedelta(hours=settings.API_TOKEN_TTL_HOURS),
    )
    return key


class BearerTokenAuthentication(BaseAuthentication):
    """Reads `Authorization: Bearer <token>` and resolves it to a user."""

    def authenticate(self, request):
        header = request.headers.get('Authorization', '')
        parts = header.split()
        if len(parts) != 2 or parts[0].lower() != 'bearer':
            return None
        try:
            token = AuthToken.objects.select_related('user').get(
                key_hash=hash_key(parts[1]),
                expires_at__gt=timezone.now(),
                user__is_active=True,
            )
        except AuthToken.DoesNotExist:
            raise AuthenticationFailed('Please sign in to continue.')
        return (token.user, token)

    def authenticate_header(self, request):
        return 'Bearer'
