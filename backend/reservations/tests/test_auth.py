from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from reservations.models import AuthToken, User
from reservations.api.auth import hash_key

LOGIN_URL = '/api/auth/login'
ME_URL = '/api/auth/me'
LOGOUT_URL = '/api/auth/logout'


class AuthTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.student = User.objects.create_user(
            email='Student@RoomWatch.test',
            password='student123',
            full_name='Sam Student',
            role=User.Role.STUDENT,
        )
        self.staff = User.objects.create_user(
            email='staff@roomwatch.test',
            password='staff123',
            full_name='Casey Staff',
            role=User.Role.STAFF,
        )
        self.inactive = User.objects.create_user(
            email='inactive@roomwatch.test',
            password='inactive123',
            full_name='Inactive User',
            role=User.Role.STUDENT,
            is_active=False,
        )

    def login(self, email, password, **extra):
        return self.client.post(
            LOGIN_URL,
            {'email': email, 'password': password},
            format='json',
            **extra,
        )



class LoginTests(AuthTestCase):
    def test_login_success(self):
        response = self.login('student@roomwatch.test', 'student123')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(
            set(data.keys()), {'token', 'user'}
        )
        self.assertEqual(
            set(data['user'].keys()), {'id', 'name', 'email', 'role'}
        )
        self.assertEqual(data['user']['email'], 'student@roomwatch.test')
        self.assertEqual(data['user']['role'], 'student')
        self.assertEqual(data['user']['name'], 'Sam Student')
        # Email lookup is case-insensitive and stored lowercase.
        self.assertEqual(self.student.email, 'student@roomwatch.test')
        # Only the hash is stored, never the raw token.
        self.assertFalse(
            AuthToken.objects.filter(key_hash=data['token']).exists()
        )
        self.assertTrue(
            AuthToken.objects.filter(key_hash=hash_key(data['token'])).exists()
        )

    def test_login_wrong_password(self):
        response = self.login('student@roomwatch.test', 'wrong')
        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.json(), {'error': 'Email or password is incorrect.'}
        )

    def test_login_unknown_email(self):
        response = self.login('nobody@roomwatch.test', 'whatever')
        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.json(), {'error': 'Email or password is incorrect.'}
        )

    def test_login_inactive_user(self):
        response = self.login('inactive@roomwatch.test', 'inactive123')
        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.json(), {'error': 'Email or password is incorrect.'}
        )

    def test_login_case_insensitive_email(self):
        response = self.login('STUDENT@ROOMWATCH.TEST', 'student123')
        self.assertEqual(response.status_code, 200)


class TokenTests(AuthTestCase):
    def bearer(self, raw_token):
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {raw_token}')

    def test_me_with_valid_token(self):
        response = self.login('student@roomwatch.test', 'student123')
        token = response.json()['token']
        self.bearer(token)
        me = self.client.get(ME_URL)
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()['user']['email'], 'student@roomwatch.test')

    def test_me_without_token(self):
        response = self.client.get(ME_URL)
        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.json(), {'error': 'Please sign in to continue.'}
        )

    def test_me_with_expired_token(self):
        token = AuthToken.objects.create(
            user=self.student,
            key_hash=hash_key('expired-key'),
            expires_at=timezone.now() - timedelta(hours=1),
        )
        self.bearer('expired-key')
        response = self.client.get(ME_URL)
        self.assertEqual(response.status_code, 401)

    def test_me_with_inactive_user_token(self):
        self.inactive.is_active = False
        self.inactive.save()
        AuthToken.objects.create(
            user=self.inactive,
            key_hash=hash_key('inactive-key'),
            expires_at=timezone.now() + timedelta(hours=1),
        )
        self.bearer('inactive-key')
        response = self.client.get(ME_URL)
        self.assertEqual(response.status_code, 401)

    def test_logout_revokes_token(self):
        response = self.login('student@roomwatch.test', 'student123')
        token = response.json()['token']
        self.bearer(token)
        logout = self.client.post(LOGOUT_URL)
        self.assertEqual(logout.status_code, 200)
        self.assertEqual(logout.json(), {'ok': True})
        self.assertFalse(
            AuthToken.objects.filter(key_hash=hash_key(token)).exists()
        )
        me = self.client.get(ME_URL)
        self.assertEqual(me.status_code, 401)


class ThrottleTests(TestCase):
    def test_login_throttled_after_ten_attempts(self):
        client = APIClient()
        ip = {'REMOTE_ADDR': '203.0.113.10'}
        codes = []
        for _ in range(11):
            response = client.post(
                LOGIN_URL,
                {'email': 'nobody@roomwatch.test', 'password': 'x'},
                format='json',
                **ip,
            )
            codes.append(response.status_code)
        self.assertEqual(codes[:10], [401] * 10)
        self.assertEqual(codes[10], 429)
        self.assertEqual(
            response.json(),
            {'error': 'Too many attempts. Try again in a minute.'},
        )
