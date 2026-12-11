import logging

from rest_framework.exceptions import NotAuthenticated
from rest_framework.response import Response
from rest_framework.views import exception_handler

logger = logging.getLogger(__name__)

GENERIC_500 = 'The server could not complete that request.'
SIGN_IN_MESSAGE = 'Please sign in to continue.'


class ApiError(Exception):
    """An API error with an explicit HTTP status and a client-safe message."""

    def __init__(self, status_code, message):
        self.status_code = status_code
        self.message = message
        super().__init__(message)


def _first_message(data):
    """Reduce DRF error data to a single human-readable message."""
    if isinstance(data, dict):
        if 'detail' in data:
            return _first_message(data['detail'])
        for value in data.values():
            return _first_message(value)
        return 'Invalid request.'
    if isinstance(data, (list, tuple)) and data:
        return _first_message(data[0])
    return str(data)


def api_exception_handler(exc, context):
    """Every API error body is {error: '<message>'}."""
    if isinstance(exc, ApiError):
        return Response({'error': exc.message}, status=exc.status_code)

    if isinstance(exc, NotAuthenticated):
        return Response({'error': SIGN_IN_MESSAGE}, status=401)

    response = exception_handler(exc, context)
    if response is not None:
        if response.status_code == 429:
            return Response(
                {'error': 'Too many attempts. Try again in a minute.'},
                status=429,
            )
        return Response(
            {'error': _first_message(response.data)},
            status=response.status_code,
        )

    logger.exception('Unhandled API exception', exc_info=exc)
    return Response({'error': GENERIC_500}, status=500)
