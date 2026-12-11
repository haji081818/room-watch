from datetime import date, timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from reservations.models import ClassSchedule, Reservation, Room, User
from reservations.api.auth import issue_token

FUTURE = timezone.localdate() + timedelta(days=30)
PAST = timezone.localdate() - timedelta(days=1)


class ReadTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='reader@roomwatch.test',
            password='reader123',
            full_name='Read Er',
            role=User.Role.STUDENT,
        )
        self.staff = User.objects.create_user(
            email='staff2@roomwatch.test',
            password='staff123',
            full_name='Staff Two',
            role=User.Role.STAFF,
        )
        self.room = Room.objects.create(
            room_number='COMLAB 201', seats=40, computers=40, capacity=40
        )
        self.room2 = Room.objects.create(
            room_number='COMLAB 202', seats=35, computers=35, capacity=35
        )
        raw = issue_token(self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {raw}')

    def availability(self, day=None):
        url = '/api/availability' + (f'?date={day}' if day else '')
        return self.client.get(url)


class RoomsTests(ReadTestCase):
    def test_rooms_contract_and_order(self):
        # Insert out of order to verify sorting by room number.
        Room.objects.create(room_number='COMLAB 101', seats=10, computers=10, capacity=10)
        response = self.client.get('/api/rooms')
        self.assertEqual(response.status_code, 200)
        rooms = response.json()['rooms']
        self.assertEqual(
            set(rooms[0].keys()), {'id', 'name', 'seats', 'computers', 'status'}
        )
        names = [r['name'] for r in rooms]
        self.assertEqual(names, sorted(names))
        self.assertTrue(all(r['status'] == 'active' for r in rooms))

    def test_rooms_requires_auth(self):
        self.client.credentials()
        response = self.client.get('/api/rooms')
        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.json(), {'error': 'Please sign in to continue.'}
        )


class AvailabilityTests(ReadTestCase):
    def test_availability_future_date_free_room(self):
        response = self.availability(FUTURE.isoformat())
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['date'], FUTURE.isoformat())
        self.assertEqual(len(data['rooms']), 2)
        item = next(r for r in data['rooms'] if r['id'] == self.room.room_id)
        self.assertEqual(
            set(item.keys()),
            {'id', 'name', 'seats', 'computers', 'status', 'state',
             'badgeState', 'badge', 'note', 'noteLead', 'nextBlock',
             'nextAvailableAt', 'timeline', 'nextUpcomingReservation'},
        )
        self.assertEqual(item['state'], 'free')
        self.assertEqual(item['badgeState'], 'free')
        self.assertEqual(item['badge'], 'Free at opening')
        self.assertEqual(item['note'], 'Free at opening')
        self.assertEqual(item['noteLead'], 'Free at opening')
        self.assertIsNone(item['nextBlock'])
        self.assertIsNone(item['nextUpcomingReservation'])
        self.assertEqual(item['nextAvailableAt'], '07:00')
        self.assertEqual(item['timeline'], [
            {'start': 420, 'end': 1140, 'state': 'free'}
        ])

    def test_availability_defaults_to_today(self):
        response = self.availability()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['date'], timezone.localdate().isoformat())

    def test_availability_invalid_date(self):
        for bad in ['not-a-date', '2026-13-40', '10/10/2026', '2026-1-1']:
            response = self.availability(bad)
            self.assertEqual(response.status_code, 400, bad)
            self.assertEqual(response.json(), {'error': 'Choose a valid date.'})

    def test_availability_past_date(self):
        response = self.availability(PAST.isoformat())
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(), {'error': 'Choose today or a future date.'}
        )

    def test_availability_maintenance_room(self):
        self.room.status = Room.Status.MAINTENANCE
        self.room.save()
        response = self.availability(FUTURE.isoformat())
        item = next(r for r in response.json()['rooms'] if r['id'] == self.room.room_id)
        self.assertEqual(item['state'], 'maintenance')
        self.assertEqual(item['badge'], 'Under maintenance')
        self.assertEqual(
            item['note'], 'Unavailable while this lab is under maintenance'
        )

    def test_availability_class_block(self):
        # FUTURE is a Thursday; pick its isoweekday for the schedule.
        ClassSchedule.objects.create(
            room=self.room,
            section='Programming 1',
            student_count=1,
            instructor='Prof X',
            day_of_week=FUTURE.isoweekday(),
            start_time='08:00',
            end_time='10:00',
            semester='First Semester',
            school_year='2026-2027',
        )
        response = self.availability(FUTURE.isoformat())
        item = next(r for r in response.json()['rooms'] if r['id'] == self.room.room_id)
        # At opening (07:00) the class has not started: free until 08:00.
        self.assertEqual(item['state'], 'free')
        self.assertEqual(item['badge'], 'Free at opening')
        self.assertEqual(item['noteLead'], 'Free at opening')
        self.assertEqual(
            item['note'],
            'Free at opening · Next: In use 8:00 AM to 10:00 AM',
        )
        self.assertEqual(item['nextBlock'], {
            'state': 'inuse', 'label': 'In use',
            'start': '8:00 AM', 'end': '10:00 AM',
        })
        # Room is free at the current time, so it is available from opening.
        self.assertEqual(item['nextAvailableAt'], '07:00')
        self.assertEqual(item['timeline'], [
            {'start': 420, 'end': 480, 'state': 'free'},
            {'start': 480, 'end': 600, 'state': 'inuse'},
            {'start': 600, 'end': 1140, 'state': 'free'},
        ])

    def test_availability_other_semester_class_blocks(self):
        # The evolved Express spec no longer filters classes by semester.
        ClassSchedule.objects.create(
            room=self.room,
            section='Old Course',
            student_count=1,
            day_of_week=FUTURE.isoweekday(),
            start_time='08:00',
            end_time='10:00',
            semester='Second Semester',
            school_year='2026-2027',
        )
        response = self.availability(FUTURE.isoformat())
        item = next(r for r in response.json()['rooms'] if r['id'] == self.room.room_id)
        self.assertIn(
            {'start': 480, 'end': 600, 'state': 'inuse'}, item['timeline']
        )

    def test_availability_approved_reservation(self):
        Reservation.objects.create(
            user=self.user,
            room=self.room,
            request_date=FUTURE,
            start_time='09:00',
            end_time='11:00',
            student_count=5,
            status=Reservation.Status.APPROVED,
            purpose='Group study',
        )
        response = self.availability(FUTURE.isoformat())
        item = next(r for r in response.json()['rooms'] if r['id'] == self.room.room_id)
        self.assertEqual(item['state'], 'free')
        self.assertEqual(item['badgeState'], 'reserved')
        self.assertEqual(item['badge'], 'Reserved')
        self.assertEqual(
            item['note'],
            'Free at opening · Next: Reserved 9:00 AM to 11:00 AM',
        )
        self.assertEqual(item['nextBlock'], {
            'state': 'reserved', 'label': 'Reserved',
            'start': '9:00 AM', 'end': '11:00 AM',
        })
        segment = next(
            s for s in item['timeline'] if s['state'] == 'reserved'
        )
        self.assertEqual(segment['start'], 540)
        self.assertEqual(segment['end'], 660)
        self.assertEqual(segment['requesterName'], 'Read Er')
        self.assertEqual(segment['purpose'], 'Group study')

    def test_availability_pending_reservation_shows_pending(self):
        Reservation.objects.create(
            user=self.user,
            room=self.room,
            request_date=FUTURE,
            start_time='09:00',
            end_time='11:00',
            student_count=5,
            status=Reservation.Status.PENDING,
        )
        response = self.availability(FUTURE.isoformat())
        item = next(r for r in response.json()['rooms'] if r['id'] == self.room.room_id)
        self.assertEqual(item['state'], 'free')
        self.assertEqual(item['badgeState'], 'pending')
        self.assertEqual(item['badge'], 'Pending later')
        self.assertIn(
            {'start': 540, 'end': 660, 'state': 'pending'}, item['timeline']
        )

    def test_availability_next_upcoming_reservation(self):
        Reservation.objects.create(
            user=self.user,
            room=self.room,
            request_date=FUTURE + timedelta(days=1),
            start_time='10:00',
            end_time='12:00',
            student_count=5,
            status=Reservation.Status.APPROVED,
        )
        # A past-dated row for the same room must not be picked.
        Reservation.objects.create(
            user=self.user,
            room=self.room2,
            request_date=FUTURE - timedelta(days=1),
            start_time='10:00',
            end_time='12:00',
            student_count=5,
            status=Reservation.Status.APPROVED,
        )
        response = self.availability(FUTURE.isoformat())
        rooms = {r['id']: r for r in response.json()['rooms']}
        self.assertEqual(rooms[self.room.room_id]['nextUpcomingReservation'], {
            'date': (FUTURE + timedelta(days=1)).isoformat(),
            'start': '10:00 AM',
            'end': '12:00 PM',
            'status': 'approved',
        })
        self.assertIsNone(rooms[self.room2.room_id]['nextUpcomingReservation'])


class RecommendationTests(ReadTestCase):
    def recommend(self, **overrides):
        body = {
            'date': FUTURE.isoformat(),
            'start': '10:00',
            'end': '12:00',
            'students': 10,
        }
        body.update(overrides)
        return self.client.post('/api/recommendations', body, format='json')

    def test_recommendations_contract(self):
        response = self.recommend()
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(set(data.keys()), {'rooms', 'source'})
        self.assertEqual(data['source'], 'rules')
        self.assertEqual(len(data['rooms']), 2)
        item = data['rooms'][0]
        self.assertEqual(
            set(item.keys()),
            {'id', 'name', 'seats', 'computers', 'freeFrom', 'freeUntil',
             'reason', 'score'},
        )
        self.assertEqual(item['freeFrom'], '10:00')
        self.assertEqual(item['freeUntil'], '12:00')
        # Smaller remaining capacity sorts first (score ascending).
        self.assertEqual(item['id'], self.room2.room_id)
        self.assertEqual(item['score'], 25)
        self.assertIn('places remain for your group', item['reason'])

    def test_recommendations_touching_range_allowed(self):
        Reservation.objects.create(
            user=self.user, room=self.room, request_date=FUTURE,
            start_time='08:00', end_time='10:00', student_count=5,
            status=Reservation.Status.APPROVED,
        )
        # Request 10:00-12:00 touches the 08:00-10:00 booking: no overlap.
        response = self.recommend(start='10:00', end='12:00')
        ids = [r['id'] for r in response.json()['rooms']]
        self.assertIn(self.room.room_id, ids)

    def test_recommendations_one_minute_overlap_excluded(self):
        Reservation.objects.create(
            user=self.user, room=self.room, request_date=FUTURE,
            start_time='08:00', end_time='10:00', student_count=5,
            status=Reservation.Status.APPROVED,
        )
        # 09:59-12:00 overlaps by one minute.
        response = self.recommend(start='09:59', end='12:00')
        ids = [r['id'] for r in response.json()['rooms']]
        self.assertNotIn(self.room.room_id, ids)
        self.assertIn(self.room2.room_id, ids)

    def test_recommendations_pending_blocks(self):
        Reservation.objects.create(
            user=self.user, room=self.room, request_date=FUTURE,
            start_time='10:00', end_time='11:00', student_count=5,
            status=Reservation.Status.PENDING,
        )
        response = self.recommend()
        ids = [r['id'] for r in response.json()['rooms']]
        self.assertNotIn(self.room.room_id, ids)

    def test_recommendations_capacity_and_status_filters(self):
        self.room.status = Room.Status.MAINTENANCE
        self.room.save()
        # students=40 exceeds room2 seats (35) -> only maintenance room left filtered too
        response = self.recommend(students=40)
        self.assertEqual(response.json()['rooms'], [])

    def test_recommendations_invalid_input(self):
        bad_bodies = [
            {'date': 'bad', 'start': '10:00', 'end': '12:00', 'students': 5},
            {'date': FUTURE.isoformat(), 'start': '12:00', 'end': '10:00', 'students': 5},
            {'date': FUTURE.isoformat(), 'start': '06:59', 'end': '08:00', 'students': 5},
            {'date': FUTURE.isoformat(), 'start': '10:00', 'end': '19:01', 'students': 5},
            {'date': FUTURE.isoformat(), 'start': '10:00', 'end': '12:00', 'students': 0},
            {'date': FUTURE.isoformat(), 'start': '10:00', 'end': '12:00', 'students': 1001},
            {'date': FUTURE.isoformat(), 'start': '25:00', 'end': '12:00', 'students': 5},
        ]
        for body in bad_bodies:
            response = self.client.post('/api/recommendations', body, format='json')
            self.assertEqual(response.status_code, 400, body)
            self.assertEqual(
                response.json(),
                {'error': 'Choose a valid date and time between 7:00 AM and 7:00 PM.'},
            )

    def test_recommendations_past_date(self):
        response = self.recommend(date=PAST.isoformat())
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(), {'error': 'Choose today or a future date.'}
        )

    def test_recommendations_requires_auth(self):
        self.client.credentials()
        response = self.recommend()
        self.assertEqual(response.status_code, 401)
