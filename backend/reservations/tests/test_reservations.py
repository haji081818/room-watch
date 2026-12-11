import threading
from datetime import timedelta

from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from reservations.models import ClassSchedule, Reservation, Room, User
from reservations.api.auth import issue_token

FUTURE = timezone.localdate() + timedelta(days=30)
PAST = timezone.localdate() - timedelta(days=1)

ROW_KEYS = {
    'id', 'userName', 'roomName', 'date', 'startTime', 'endTime',
    'students', 'purpose', 'declineReason', 'classType', 'status',
}


class ReservationTestCase(TestCase):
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
            room_number='COMLAB 202', seats=20, computers=20, capacity=20
        )
        self.as_user(self.student)

    def as_user(self, user):
        raw = issue_token(user)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {raw}')

    def as_staff(self):
        self.as_user(self.staff)

    def create_reservation(self, **overrides):
        body = {
            'roomId': self.room.room_id,
            'date': FUTURE.isoformat(),
            'start': '10:00',
            'end': '12:00',
            'students': 10,
            'purpose': 'Programming review',
        }
        body.update(overrides)
        return self.client.post('/api/reservations', body, format='json')

    def make_reservation(self, user=None, room=None, status=Reservation.Status.PENDING,
                         date=FUTURE, start='10:00', end='12:00', students=10):
        return Reservation.objects.create(
            user=user or self.student,
            room=room or self.room,
            request_date=date,
            start_time=start,
            end_time=end,
            student_count=students,
            status=status,
        )


class CreateReservationTests(ReservationTestCase):
    def test_create_success(self):
        response = self.create_reservation()
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertEqual(set(data.keys()), {'id', 'status'})
        self.assertEqual(data['status'], 'pending')
        res = Reservation.objects.get(reserve_id=data['id'])
        self.assertEqual(res.user, self.student)
        self.assertEqual(res.status, 'pending')
        self.assertEqual(res.student_count, 10)
        self.assertEqual(res.purpose, 'Programming review')

    def test_create_purpose_first_letter_uppercased(self):
        response = self.create_reservation(purpose='  cs 101 lecture  ')
        self.assertEqual(response.status_code, 201)
        res = Reservation.objects.get(reserve_id=response.json()['id'])
        self.assertEqual(res.purpose, 'Cs 101 lecture')

    def test_create_requires_purpose(self):
        body = {
            'roomId': self.room.room_id,
            'date': FUTURE.isoformat(),
            'start': '10:00',
            'end': '12:00',
            'students': 10,
        }
        response = self.client.post('/api/reservations', body, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(),
            {'error': 'Enter a valid reservation date, time, and purpose '
                      'of 1 to 120 characters.'},
        )

    def test_create_cannot_set_user_or_status(self):
        response = self.create_reservation(user=self.other.pk, status='approved')
        self.assertEqual(response.status_code, 201)
        res = Reservation.objects.get(reserve_id=response.json()['id'])
        self.assertEqual(res.user, self.student)
        self.assertEqual(res.status, 'pending')

    def test_create_invalid_input(self):
        bad = [
            {'roomId': 0},
            {'roomId': 'abc'},
            {'date': 'not-a-date'},
            {'date': '2026-13-40'},
            {'start': '25:00'},
            {'start': '12:00', 'end': '10:00'},
            {'start': '06:59', 'end': '08:00'},
            {'start': '10:00', 'end': '19:01'},
            {'students': 0},
            {'students': 1001},
            {'students': 'many'},
            {'purpose': ''},
            {'purpose': '   '},
            {'purpose': 'x' * 121},
        ]
        for override in bad:
            response = self.create_reservation(**override)
            self.assertEqual(response.status_code, 400, override)
            self.assertEqual(
                response.json(),
                {'error': 'Enter a valid reservation date, time, and purpose '
                          'of 1 to 120 characters.'},
            )

    def test_create_past_date(self):
        response = self.create_reservation(date=PAST.isoformat())
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(), {'error': 'Choose today or a future date.'}
        )

    def test_create_unknown_room(self):
        response = self.create_reservation(roomId=9999)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(), {'error': 'This lab is not available for requests.'}
        )

    def test_create_maintenance_room(self):
        self.room.status = Room.Status.MAINTENANCE
        self.room.save()
        response = self.create_reservation()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(), {'error': 'This lab is not available for requests.'}
        )

    def test_create_capacity_exceeded(self):
        response = self.create_reservation(students=41)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(),
            {'error': 'This lab does not have enough seats or computers.'},
        )

    def test_create_overlap_conflict(self):
        self.make_reservation(status=Reservation.Status.PENDING)
        response = self.create_reservation()
        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.json(),
            {'error': 'This lab was just booked for part of that time. '
                      'Search again to see current availability.'},
        )

    def test_create_touching_range_allowed(self):
        self.make_reservation(start='08:00', end='10:00')
        response = self.create_reservation(start='10:00', end='12:00')
        self.assertEqual(response.status_code, 201)

    def test_create_declined_does_not_block(self):
        self.make_reservation(status=Reservation.Status.DECLINED)
        response = self.create_reservation()
        self.assertEqual(response.status_code, 201)

    def test_create_requires_auth(self):
        self.client.credentials()
        response = self.create_reservation()
        self.assertEqual(response.status_code, 401)


class ListReservationsTests(ReservationTestCase):
    def test_mine_returns_only_own_newest_first(self):
        self.make_reservation(date=FUTURE - timedelta(days=5))
        self.make_reservation(date=FUTURE)
        self.make_reservation(user=self.other)
        response = self.client.get('/api/reservations/mine')
        self.assertEqual(response.status_code, 200)
        rows = response.json()['reservations']
        self.assertEqual(len(rows), 2)
        for row in rows:
            self.assertEqual(set(row.keys()), ROW_KEYS)
            self.assertEqual(row['classType'], 'Computer Lab')
            self.assertEqual(row['userName'], 'Sam Student')
            self.assertEqual(row['roomName'], 'COMLAB 201')
        self.assertEqual(rows[0]['date'], FUTURE.isoformat())

    def test_staff_list_and_status_filter(self):
        self.make_reservation(status=Reservation.Status.PENDING)
        self.make_reservation(status=Reservation.Status.APPROVED,
                              start='13:00', end='14:00')
        self.make_reservation(status=Reservation.Status.CANCELLED,
                              start='15:00', end='16:00')
        self.as_user(self.other)
        denied = self.client.get('/api/reservations')
        self.assertEqual(denied.status_code, 403)
        self.assertEqual(
            denied.json(), {'error': 'Staff access is required.'}
        )
        self.client.credentials()
        anon = self.client.get('/api/reservations')
        self.assertEqual(anon.status_code, 401)
        self.as_staff()
        response = self.client.get('/api/reservations')
        self.assertEqual(response.status_code, 200)
        rows = response.json()['reservations']
        self.assertEqual(len(rows), 3)
        for row in rows:
            self.assertEqual(set(row.keys()), ROW_KEYS)
        # Ordered by date then start time.
        starts = [r['startTime'] for r in rows]
        self.assertEqual(starts, sorted(starts))
        filtered = self.client.get('/api/reservations?status=pending')
        self.assertEqual(len(filtered.json()['reservations']), 1)
        cancelled = self.client.get('/api/reservations?status=cancelled')
        self.assertEqual(len(cancelled.json()['reservations']), 1)
        bogus = self.client.get('/api/reservations?status=bogus')
        self.assertEqual(len(bogus.json()['reservations']), 3)


class CancelDeleteTests(ReservationTestCase):
    def test_cancel_own_pending(self):
        res = self.make_reservation()
        response = self.client.patch(f'/api/reservations/{res.reserve_id}/cancel')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'ok': True})
        res.refresh_from_db()
        self.assertEqual(res.status, 'cancelled')

    def test_cancel_own_approved(self):
        res = self.make_reservation(status=Reservation.Status.APPROVED)
        response = self.client.patch(f'/api/reservations/{res.reserve_id}/cancel')
        self.assertEqual(response.status_code, 200)
        res.refresh_from_db()
        self.assertEqual(res.status, 'cancelled')

    def test_cancel_other_users_404(self):
        res = self.make_reservation(user=self.other)
        response = self.client.patch(f'/api/reservations/{res.reserve_id}/cancel')
        self.assertEqual(response.status_code, 404)
        self.assertEqual(
            response.json(), {'error': 'That request could not be cancelled.'}
        )

    def test_cancel_declined_404(self):
        res = self.make_reservation(status=Reservation.Status.DECLINED)
        response = self.client.patch(f'/api/reservations/{res.reserve_id}/cancel')
        self.assertEqual(response.status_code, 404)

    def test_delete_own_cancelled(self):
        res = self.make_reservation(status=Reservation.Status.CANCELLED)
        response = self.client.delete(f'/api/reservations/{res.reserve_id}')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'ok': True})
        self.assertFalse(Reservation.objects.filter(reserve_id=res.reserve_id).exists())

    def test_delete_own_declined(self):
        res = self.make_reservation(status=Reservation.Status.DECLINED)
        response = self.client.delete(f'/api/reservations/{res.reserve_id}')
        self.assertEqual(response.status_code, 200)

    def test_delete_pending_404(self):
        res = self.make_reservation(status=Reservation.Status.PENDING)
        response = self.client.delete(f'/api/reservations/{res.reserve_id}')
        self.assertEqual(response.status_code, 404)
        self.assertEqual(
            response.json(),
            {'error': 'Only declined or cancelled requests can be deleted.'},
        )

    def test_delete_other_users_404(self):
        res = self.make_reservation(user=self.other, status=Reservation.Status.CANCELLED)
        response = self.client.delete(f'/api/reservations/{res.reserve_id}')
        self.assertEqual(response.status_code, 404)


class DecisionTests(ReservationTestCase):
    def decide(self, res, value, reason=None):
        self.as_staff()
        body = {'status': value}
        if reason is not None:
            body['reason'] = reason
        return self.client.patch(
            f'/api/reservations/{res.reserve_id}/decision',
            body, format='json',
        )

    def test_decision_requires_staff(self):
        res = self.make_reservation()
        response = self.client.patch(
            f'/api/reservations/{res.reserve_id}/decision',
            {'status': 'approved'}, format='json',
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(
            response.json(), {'error': 'Staff access is required.'}
        )

    def test_decision_invalid_status(self):
        res = self.make_reservation()
        response = self.decide(res, 'maybe')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'error': 'Choose approve or decline.'})

    def test_decision_non_pending_400(self):
        res = self.make_reservation(status=Reservation.Status.APPROVED)
        response = self.decide(res, 'declined', reason='No longer needed')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(), {'error': 'This request is no longer pending.'}
        )

    def test_decision_missing_400(self):
        response = self.decide(type('R', (), {'reserve_id': 9999})(), 'approved')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(), {'error': 'This request is no longer pending.'}
        )

    def test_approve_success(self):
        res = self.make_reservation()
        response = self.decide(res, 'approved')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'ok': True, 'status': 'approved'})
        res.refresh_from_db()
        self.assertEqual(res.status, 'approved')
        self.assertEqual(res.reviewed_by, self.staff)
        self.assertIsNotNone(res.reviewed_at)
        self.assertIsNone(res.decline_reason)

    def test_decline_success(self):
        res = self.make_reservation()
        response = self.decide(res, 'declined', reason='  Lab is booked  ')
        self.assertEqual(response.status_code, 200)
        res.refresh_from_db()
        self.assertEqual(res.status, 'declined')
        self.assertEqual(res.decline_reason, 'Lab is booked')
        self.assertEqual(res.reviewed_by, self.staff)
        self.assertIsNotNone(res.reviewed_at)

    def test_decline_requires_reason(self):
        res = self.make_reservation()
        for reason in (None, '', '   '):
            response = self.decide(res, 'declined', reason=reason)
            self.assertEqual(response.status_code, 400, reason)
            self.assertEqual(
                response.json(),
                {'error': 'Provide a reason before declining this request.'},
            )
        res.refresh_from_db()
        self.assertEqual(res.status, 'pending')

    def test_decline_reason_too_long(self):
        res = self.make_reservation()
        response = self.decide(res, 'declined', reason='x' * 501)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(),
            {'error': 'The decline reason must be 500 characters or fewer.'},
        )

    def test_approve_conflict_with_approved(self):
        self.make_reservation(user=self.other, status=Reservation.Status.APPROVED)
        res = self.make_reservation(status=Reservation.Status.PENDING)
        response = self.decide(res, 'approved')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(),
            {'error': 'This request conflicts with another approved '
                      'reservation or class.'},
        )
        res.refresh_from_db()
        self.assertEqual(res.status, 'pending')

    def test_approve_conflict_with_class(self):
        ClassSchedule.objects.create(
            room=self.room, section='CS 101', student_count=30,
            day_of_week=FUTURE.isoweekday(),
            start_time='11:00', end_time='13:00',
            semester='First Semester', school_year='2026-2027',
        )
        res = self.make_reservation(start='10:00', end='12:00')
        response = self.decide(res, 'approved')
        self.assertEqual(response.status_code, 400)

    def test_approve_ignores_pending_reservations(self):
        # Plan: approval re-checks classes and approved reservations only.
        self.make_reservation(user=self.other, status=Reservation.Status.PENDING,
                              start='10:00', end='11:00')
        self.make_reservation(user=self.other, status=Reservation.Status.PENDING,
                              start='11:00', end='12:00')
        res = self.make_reservation(start='10:00', end='12:00')
        response = self.decide(res, 'approved')
        self.assertEqual(response.status_code, 200)


class ConcurrentBookingTests(TransactionTestCase):
    """Two simultaneous requests for one slot: exactly one succeeds."""

    def test_two_simultaneous_requests_one_slot(self):
        user_a = User.objects.create_user(
            email='a@roomwatch.test', password='x', full_name='A',
            role=User.Role.STUDENT,
        )
        user_b = User.objects.create_user(
            email='b@roomwatch.test', password='x', full_name='B',
            role=User.Role.STUDENT,
        )
        room = Room.objects.create(
            room_number='COMLAB 201', seats=40, computers=40, capacity=40
        )
        token_a = issue_token(user_a)
        token_b = issue_token(user_b)
        body = {
            'roomId': room.room_id,
            'date': FUTURE.isoformat(),
            'start': '10:00',
            'end': '12:00',
            'students': 10,
            'purpose': 'Concurrent booking',
        }
        results = []

        def attempt(token):
            client = APIClient()
            client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
            response = client.post('/api/reservations', body, format='json')
            results.append(response.status_code)

        threads = [
            threading.Thread(target=attempt, args=(token_a,)),
            threading.Thread(target=attempt, args=(token_b,)),
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)

        self.assertEqual(sorted(results), [201, 409])
        self.assertEqual(
            Reservation.objects.filter(request_date=FUTURE).count(), 1
        )
