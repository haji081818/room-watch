"""Tests for the evolved Express contract endpoints (Phase 9 port)."""

from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from reservations.models import (
    AuthToken,
    ClassSchedule,
    Reservation,
    Room,
    User,
)
from reservations.api.auth import issue_token

TODAY = timezone.localdate()
FUTURE = TODAY + timedelta(days=30)


class ContractTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.student = User.objects.create_user(
            email='student@roomwatch.test', password='x',
            full_name='Sam Student', role=User.Role.STUDENT,
        )
        self.other = User.objects.create_user(
            email='other@roomwatch.test', password='x',
            full_name='Other User', role=User.Role.STUDENT,
        )
        self.staff = User.objects.create_user(
            email='staff@roomwatch.test', password='x',
            full_name='Casey Staff', role=User.Role.STAFF,
        )
        self.room = Room.objects.create(
            room_number='COMLAB 201', seats=40, computers=40, capacity=40
        )
        self.room2 = Room.objects.create(
            room_number='COMLAB 202', seats=35, computers=35, capacity=35
        )
        self.as_staff()

    def as_user(self, user):
        self.client.credentials(
            HTTP_AUTHORIZATION=f'Bearer {issue_token(user)}'
        )

    def as_staff(self):
        self.as_user(self.staff)

    def as_student(self):
        self.as_user(self.student)

    def make_reservation(self, **overrides):
        kwargs = {
            'user': self.student, 'room': self.room,
            'request_date': FUTURE, 'start_time': '10:00', 'end_time': '12:00',
            'student_count': 10, 'status': Reservation.Status.PENDING,
            'purpose': 'Group study',
        }
        kwargs.update(overrides)
        return Reservation.objects.create(**kwargs)


class BookingDecisionTests(ContractTestCase):
    def test_approve_endpoint(self):
        res = self.make_reservation()
        response = self.client.put(f'/api/bookings/{res.reserve_id}/approve')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'ok': True, 'status': 'approved'})
        res.refresh_from_db()
        self.assertEqual(res.status, 'approved')
        self.assertEqual(res.reviewed_by, self.staff)
        self.assertIsNotNone(res.reviewed_at)

    def test_decline_endpoint_with_reason(self):
        res = self.make_reservation()
        response = self.client.put(
            f'/api/bookings/{res.reserve_id}/decline',
            {'reason': 'Outside lab hours'}, format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'ok': True, 'status': 'declined'})
        res.refresh_from_db()
        self.assertEqual(res.status, 'declined')
        self.assertEqual(res.decline_reason, 'Outside lab hours')

    def test_decline_endpoint_requires_reason(self):
        res = self.make_reservation()
        response = self.client.put(
            f'/api/bookings/{res.reserve_id}/decline', {}, format='json'
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(),
            {'error': 'Provide a reason before declining this request.'},
        )

    def test_booking_endpoints_staff_only(self):
        res = self.make_reservation()
        self.as_student()
        for action in ('approve', 'decline'):
            response = self.client.put(f'/api/bookings/{res.reserve_id}/{action}')
            self.assertEqual(response.status_code, 403, action)

    def test_approve_conflict_is_400(self):
        self.make_reservation(
            user=self.other, status=Reservation.Status.APPROVED,
            start_time='10:00', end_time='11:00',
        )
        res = self.make_reservation(start_time='10:30', end_time='11:30')
        response = self.client.put(f'/api/bookings/{res.reserve_id}/approve')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(),
            {'error': 'This request conflicts with another approved '
                      'reservation or class.'},
        )

    def test_approve_maintenance_room_conflict(self):
        self.room.status = Room.Status.MAINTENANCE
        self.room.save()
        res = self.make_reservation()
        response = self.client.put(f'/api/bookings/{res.reserve_id}/approve')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(), {'error': 'This lab is under maintenance.'}
        )


class StaffPendingTests(ContractTestCase):
    def test_pending_requests_shape_and_clash(self):
        res = self.make_reservation()
        # An approved reservation overlapping -> has_clash True.
        self.make_reservation(
            user=self.other, status=Reservation.Status.APPROVED,
            start_time='11:00', end_time='13:00',
        )
        response = self.client.get('/api/staff/requests/pending')
        self.assertEqual(response.status_code, 200)
        rows = response.json()['reservations']
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual(row['id'], res.reserve_id)
        self.assertEqual(row['userName'], 'Sam Student')
        self.assertEqual(row['purpose'], 'Group study')
        self.assertTrue(row['has_clash'])

    def test_pending_no_clash(self):
        self.make_reservation()
        response = self.client.get('/api/staff/requests/pending')
        row = response.json()['reservations'][0]
        self.assertFalse(row['has_clash'])

    def test_pending_class_clash(self):
        ClassSchedule.objects.create(
            room=self.room, section='CS 101', student_count=30,
            day_of_week=FUTURE.isoweekday(),
            start_time='09:00', end_time='11:00',
            semester='First Semester', school_year='2026-2027',
        )
        self.make_reservation()
        response = self.client.get('/api/staff/requests/pending')
        self.assertTrue(response.json()['reservations'][0]['has_clash'])

    def test_pending_staff_only(self):
        self.as_student()
        response = self.client.get('/api/staff/requests/pending')
        self.assertEqual(response.status_code, 403)


class StaffOverviewTests(ContractTestCase):
    def test_overview_contract(self):
        response = self.client.get('/api/staff/overview')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(
            set(data.keys()), {'stats', 'busiestHours', 'upcoming', 'labs'}
        )
        self.assertEqual(
            set(data['stats'].keys()),
            {'pending', 'approvedToday', 'busyNow', 'openLabs',
             'utilizationToday'},
        )
        self.assertEqual(data['stats']['openLabs'], 2)
        self.assertEqual(len(data['busiestHours']), 12)
        self.assertEqual(data['labs'][0]['state'], 'free')

    def test_overview_counts(self):
        self.make_reservation(status=Reservation.Status.PENDING)
        # Approved all day today so busyNow is deterministic at any hour.
        approved = self.make_reservation(
            status=Reservation.Status.APPROVED,
            request_date=TODAY, start_time='07:00', end_time='19:00',
        )
        approved.reviewed_at = timezone.now()
        approved.save()
        data = self.client.get('/api/staff/overview').json()
        self.assertEqual(data['stats']['pending'], 1)
        self.assertEqual(data['stats']['approvedToday'], 1)
        self.assertEqual(data['stats']['busyNow'], 1)
        hours = {h['hour']: h['value'] for h in data['busiestHours']}
        self.assertEqual(hours[7], 1)


class StaffAccountsTests(ContractTestCase):
    def test_list_accounts(self):
        response = self.client.get('/api/staff/accounts')
        self.assertEqual(response.status_code, 200)
        accounts = response.json()['accounts']
        self.assertEqual(len(accounts), 3)
        first = accounts[0]
        self.assertEqual(
            set(first.keys()), {'id', 'name', 'email', 'role', 'active'}
        )
        self.assertTrue(first['active'])

    def test_create_account(self):
        response = self.client.post('/api/staff/accounts', {
            'name': 'New Person', 'email': 'NEW@RoomWatch.Test',
            'role': 'faculty', 'password': 'password123',
        }, format='json')
        self.assertEqual(response.status_code, 201)
        account = response.json()['account']
        self.assertEqual(account['name'], 'New Person')
        self.assertEqual(account['email'], 'new@roomwatch.test')
        self.assertEqual(account['role'], 'faculty')
        self.assertTrue(account['active'])
        self.assertTrue(
            User.objects.filter(email='new@roomwatch.test').exists()
        )

    def test_create_account_validation(self):
        cases = [
            ({'name': '', 'email': 'a@b.co', 'role': 'student',
              'password': 'password123'}, 'Enter a name of up to 100 characters.'),
            ({'name': 'X', 'email': 'bad', 'role': 'student',
              'password': 'password123'}, 'Enter a valid email address.'),
            ({'name': 'X', 'email': 'a@b.co', 'role': 'student',
              'password': 'short'}, 'Use a password with at least 8 characters.'),
            ({'name': 'X', 'email': 'a@b.co', 'role': 'admin',
              'password': 'password123'}, 'Choose student, faculty, or staff.'),
        ]
        for body, message in cases:
            response = self.client.post('/api/staff/accounts', body, format='json')
            self.assertEqual(response.status_code, 400, body)
            self.assertEqual(response.json(), {'error': message})

    def test_create_account_duplicate_email(self):
        response = self.client.post('/api/staff/accounts', {
            'name': 'Dup', 'email': 'student@roomwatch.test',
            'role': 'student', 'password': 'password123',
        }, format='json')
        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.json(),
            {'error': 'An account with that email already exists.'},
        )

    def test_deactivate_account(self):
        issue_token(self.student)  # give them a live token to revoke
        response = self.client.put(
            f'/api/staff/accounts/{self.student.user_id}/deactivate'
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'ok': True, 'active': False})
        self.student.refresh_from_db()
        self.assertFalse(self.student.is_active)
        # Their tokens are revoked.
        self.assertFalse(
            AuthToken.objects.filter(user=self.student).exists()
        )

    def test_deactivate_self_forbidden(self):
        response = self.client.put(
            f'/api/staff/accounts/{self.staff.user_id}/deactivate'
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(),
            {'error': 'You cannot deactivate your own account.'},
        )

    def test_deactivate_missing_404(self):
        response = self.client.put('/api/staff/accounts/9999/deactivate')
        self.assertEqual(response.status_code, 404)
        self.assertEqual(
            response.json(), {'error': 'Account was not found.'}
        )

    def test_accounts_staff_only(self):
        self.as_student()
        response = self.client.get('/api/staff/accounts')
        self.assertEqual(response.status_code, 403)


class StaffReservationDeleteTests(ContractTestCase):
    def test_staff_delete_any_status(self):
        res = self.make_reservation(status=Reservation.Status.APPROVED)
        response = self.client.delete(f'/api/staff/reservations/{res.reserve_id}')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'ok': True})
        self.assertFalse(
            Reservation.objects.filter(reserve_id=res.reserve_id).exists()
        )

    def test_staff_delete_missing_404(self):
        response = self.client.delete('/api/staff/reservations/9999')
        self.assertEqual(response.status_code, 404)
        self.assertEqual(
            response.json(), {'error': 'That reservation could not be found.'}
        )

    def test_staff_delete_staff_only(self):
        res = self.make_reservation()
        self.as_student()
        response = self.client.delete(f'/api/staff/reservations/{res.reserve_id}')
        self.assertEqual(response.status_code, 403)


class RoomMaintenanceTests(ContractTestCase):
    def test_maintenance_put(self):
        response = self.client.put(
            f'/api/rooms/{self.room.room_id}/maintenance',
            {'closed': True}, format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'ok': True})
        self.room.refresh_from_db()
        self.assertEqual(self.room.status, 'maintenance')

        response = self.client.put(
            f'/api/rooms/{self.room.room_id}/maintenance',
            {'closed': False}, format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.room.refresh_from_db()
        self.assertEqual(self.room.status, 'active')

    def test_maintenance_invalid_body(self):
        for body in ({}, {'closed': 'yes'}, {'closed': 1}):
            response = self.client.put(
                f'/api/rooms/{self.room.room_id}/maintenance',
                body, format='json',
            )
            self.assertEqual(response.status_code, 400, body)
            self.assertEqual(
                response.json(),
                {'error': 'Choose whether the lab is closed for maintenance.'},
            )

    def test_maintenance_missing_room_404(self):
        response = self.client.put(
            '/api/rooms/9999/maintenance', {'closed': True}, format='json'
        )
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'error': 'Lab was not found.'})


class AiInsightsTests(ContractTestCase):
    @override_settings(AI_API_URL='', AI_API_KEY='', AI_MODEL='')
    def test_insights_unconfigured_uses_lab_metrics(self):
        response = self.client.get('/api/ai/insights')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['source'], 'fallback')
        self.assertIn('pending requests', response.json()['text'])

    def test_insights_staff_only(self):
        self.as_student()
        response = self.client.get('/api/ai/insights')
        self.assertEqual(response.status_code, 403)
