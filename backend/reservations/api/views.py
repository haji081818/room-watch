from django.contrib.auth.hashers import check_password, make_password
from django.http import JsonResponse
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from reservations.models import User

from .auth import issue_token
from .exceptions import ApiError
from .serializers import LoginSerializer

# Used so the password check takes the same time whether or not the email exists.
DUMMY_PASSWORD_HASH = make_password('roomwatch-timing-equalizer')

LOGIN_FAILED = 'Email or password is incorrect.'


def public_user(user):
    return {
        'id': user.pk,
        'name': user.full_name,
        'email': user.email,
        'role': user.role,
    }


def api_info(request):
    return JsonResponse({'name': 'RoomWatch API', 'status': 'ok'})


class LoginView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        if not serializer.is_valid():
            raise ApiError(status.HTTP_401_UNAUTHORIZED, LOGIN_FAILED)
        email = serializer.validated_data['email'].strip().lower()
        password = serializer.validated_data['password']

        user = User.objects.filter(email=email).first()
        stored_hash = user.password if user else DUMMY_PASSWORD_HASH
        password_ok = check_password(password, stored_hash)

        if not user or not user.is_active or not password_ok:
            raise ApiError(status.HTTP_401_UNAUTHORIZED, LOGIN_FAILED)

        token = issue_token(user)
        return Response({'token': token, 'user': public_user(user)})


class MeView(APIView):
    def get(self, request):
        return Response({'user': public_user(request.user)})


class LogoutView(APIView):
    def post(self, request):
        token = request.auth
        if token is not None:
            token.delete()
        return Response({'ok': True})
