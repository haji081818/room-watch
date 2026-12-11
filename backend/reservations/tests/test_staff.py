from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from reservations.models import ClassSchedule, Reservation, Room, User
from reservations.api.auth import issue_token

TODAY = timezone.localdate()
FUTURE = TODAY + timedelta(days=30)
# A date inside the current Mon-Sun week (today if weekday, else upcoming Monday).
WEEK_MONDAY = TODAY - timedelta(days=TODAY.isoweekday() - 1)
NEXT_MONDAY = WEEK_MONDAY + timedelta(days=7)

SCHEDULE_ROW_KEYS = {'id', 'roomId', 'day', 'startTime', 'endTime', 'subject', 'instructor'}


class StaffTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.student = User.objects.create_user(
            email='student@roomwatch.test', password='x',
            full_name='Sam Student', role=User.Role.STUDENT,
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

    def schedule_body(self, **overrides):
        body = {
            'roomId': self.room.room_id,
            'day': FUTURE.isoweekday(),
            'startTime': '08:00',
            'endTime': '10:00',
            'subject': 'Programming 1',
            'instructor': 'Prof X',
        }
        body.update(overrides)
        return body

    def make_reservation(self, **overrides):
        kwargs = {
            'user': self.student, 'room': self.room,
            'request_date': FUTURE, 'start_time': '10:00', 'end_time': '12:00',
            'student_count': 10, 'status': Reservation.Status.PENDING,
        }
        kwargs.update(overrides)
        return Reservation.objects.create(**kwargs)


class ScheduleTests(StaffTestCase):
    def test_staff_endpoints_forbidden_for_student(self):
        self.as_student()
        for method, url in [
            ('get', '/api/schedules?roomId=1'),
            ('post', '/api/schedules'),
            ('get', '/api/staff/dashboard'),
            ('get', '/api/staff/summary'),
        ]:
            response = getattr(self.client, method)(url)
            self.assertEqual(response.status_code, 403, url)
            self.assertEqual(
                response.json(), {'error': 'Staff access is required.'}
            )
        self.client.credentials()
        response = self.client.get('/api/staff/dashboard')
        self.assertEqual(response.status_code, 401)

    def test_list_schedules_requires_room(self):
        response = self.client.get('/api/schedules')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'error': 'Choose a lab first.'})
        response = self.client.get('/api/schedules?roomId=abc')
        self.assertEqual(response.status_code, 400)

    def test_list_schedules_contract(self):
        ClassSchedule.objects.create(
            room=self.room, section='DB', student_count=1, instructor='Dr Y',
            day_of_week=3, start_time='10:00', end_time='12:00',
            semester='First Semester', school_year='2026-2027',
        )
        ClassSchedule.objects.create(
            room=self.room, section='Web', student_count=1, instructor='',
            day_of_week=1, start_time='08:00', end_time='09:00',
            semester='First Semester', school_year='2026-2027',
        )
        response = self.client.get(f'/api/schedules?roomId={self.room.room_id}')
        self.assertEqual(response.status_code, 200)
        schedules = response.json()['schedules']
        self.assertEqual(len(schedules), 2)
        self.assertEqual(set(schedules[0].keys()), SCHEDULE_ROW_KEYS)
        # Ordered by day then start time.
        self.assertEqual(schedules[0]['day'], 1)
        self.assertEqual(schedules[1]['day'], 3)
        self.assertEqual(schedules[1]['instructor'], 'Dr Y')
        self.assertEqual(schedules[1]['startTime'], '10:00:00')

    def test_create_schedule(self):
        response = self.client.post(
            '/api/schedules', self.schedule_body(), format='json'
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'ok': True})
        item = ClassSchedule.objects.get(room=self.room)
        self.assertEqual(item.section, 'Programming 1')
        self.assertEqual(item.instructor, 'Prof X')
        self.assertEqual(item.student_count, 1)
        self.assertEqual(item.semester, 'First Semester')
        self.assertEqual(item.school_year, '2026-2027')

    def test_create_schedule_invalid(self):
        bad = [
            {'day': 0}, {'day': 8}, {'day': 'x'},
            {'subject': ''}, {'subject': '   '},
            {'startTime': '25:00'}, {'startTime': '12:00', 'endTime': '10:00'},
            {'startTime': '06:00', 'endTime': '08:00'},
            {'startTime': '10:00', 'endTime': '19:30'},
        ]
        for override in bad:
            response = self.client.post(
                '/api/schedules', self.schedule_body(**override), format='json'
            )
            self.assertEqual(response.status_code, 400, override)
            self.assertEqual(
                response.json(),
                {'error': 'Enter a subject and a valid class time between '
                          '7:00 AM and 7:00 PM.'},
            )

    def test_create_schedule_missing_room(self):
        response = self.client.post(
            '/api/schedules', self.schedule_body(roomId=0), format='json'
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'error': 'Choose a lab first.'})
        response = self.client.post(
            '/api/schedules', self.schedule_body(roomId=9999), format='json'
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'error': 'Choose a lab first.'})

    def test_create_schedule_class_conflict(self):
        ClassSchedule.objects.create(
            room=self.room, section='Existing', student_count=1,
            day_of_week=FUTURE.isoweekday(),
            start_time='09:00', end_time='11:00',
            semester='First Semester', school_year='2026-2027',
        )
        response = self.client.post(
            '/api/schedules', self.schedule_body(), format='json'
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.json(),
            {'error': 'That class overlaps an existing class or approved '
                      'reservation.'},
        )

    def test_create_schedule_touching_allowed(self):
        ClassSchedule.objects.create(
            room=self.room, section='Existing', student_count=1,
            day_of_week=FUTURE.isoweekday(),
            start_time='10:00', end_time='12:00',
            semester='First Semester', school_year='2026-2027',
        )
        response = self.client.post(
            '/api/schedules',
            self.schedule_body(startTime='08:00', endTime='10:00'),
            format='json',
        )
        self.assertEqual(response.status_code, 200)

    def test_create_schedule_other_day_ok(self):
        ClassSchedule.objects.create(
            room=self.room, section='Existing', student_count=1,
            day_of_week=FUTURE.isoweekday(),
            start_time='08:00', end_time='10:00',
            semester='First Semester', school_year='2026-2027',
        )
        response = self.client.post(
            '/api/schedules',
            self.schedule_body(day=(FUTURE.isoweekday() % 7) + 1),
            format='json',
        )
        self.assertEqual(response.status_code, 200)

    def test_create_schedule_approved_reservation_conflict(self):
        # Reservation on a future date whose weekday equals the schedule day.
        target = FUTURE
        self.make_reservation(
            request_date=target, start_time='09:00', end_time='11:00',
            status=Reservation.Status.APPROVED,
        )
        response = self.client.post(
            '/api/schedules', self.schedule_body(day=target.isoweekday()),
            format='json',
        )
        self.assertEqual(response.status_code, 409)

    def test_create_schedule_pending_reservation_ok(self):
        self.make_reservation(
            request_date=FUTURE, start_time='09:00', end_time='11:00',
            status=Reservation.Status.PENDING,
        )
        response = self.client.post(
            '/api/schedules', self.schedule_body(day=FUTURE.isoweekday()),
            format='json',
        )
        self.assertEqual(response.status_code, 200)

    def test_update_schedule(self):
        item = ClassSchedule.objects.create(
            room=self.room, section='Old', student_count=1, instructor='Old',
            day_of_week=1, start_time='08:00', end_time='09:00',
            semester='Second Semester', school_year='2025-2026',
        )
        response = self.client.put(
            f'/api/schedules/{item.schedule_id}',
            self.schedule_body(), format='json',
        )
        self.assertEqual(response.status_code, 200)
        item.refresh_from_db()
        self.assertEqual(item.section, 'Programming 1')
        self.assertEqual(item.instructor, 'Prof X')
        self.assertEqual(item.semester, 'First Semester')
        self.assertEqual(item.school_year, '2026-2027')

    def test_update_schedule_404(self):
        response = self.client.put(
            '/api/schedules/9999', self.schedule_body(), format='json'
        )
        self.assertEqual(response.status_code, 404)
        self.assertEqual(
            response.json(), {'error': 'Class schedule was not found.'}
        )

    def test_update_schedule_excludes_self_conflict(self):
        item = ClassSchedule.objects.create(
            room=self.room, section='Same', student_count=1,
            day_of_week=FUTURE.isoweekday(),
            start_time='08:00', end_time='10:00',
            semester='First Semester', school_year='2026-2027',
        )
        response = self.client.put(
            f'/api/schedules/{item.schedule_id}',
            self.schedule_body(subject='Renamed'), format='json',
        )
        self.assertEqual(response.status_code, 200)

    def test_delete_schedule(self):
        item = ClassSchedule.objects.create(
            room=self.room, section='Gone', student_count=1,
            day_of_week=1, start_time='08:00', end_time='09:00',
            semester='First Semester', school_year='2026-2027',
        )
        response = self.client.delete(f'/api/schedules/{item.schedule_id}')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'ok': True})
        self.assertFalse(ClassSchedule.objects.filter(schedule_id=item.schedule_id).exists())

    def test_delete_schedule_404(self):
        response = self.client.delete('/api/schedules/9999')
        self.assertEqual(response.status_code, 404)
        self.assertEqual(
            response.json(), {'error': 'Class schedule was not found.'}
        )


class RoomStatusTests(StaffTestCase):
    def test_patch_room_status(self):
        response = self.client.patch(
            f'/api/rooms/{self.room.room_id}',
            {'status': 'maintenance'}, format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'ok': True})
        self.room.refresh_from_db()
        self.assertEqual(self.room.status, 'maintenance')

    def test_patch_room_status_invalid(self):
        response = self.client.patch(
            f'/api/rooms/{self.room.room_id}', {'status': 'broken'}, format='json'
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(), {'error': 'Choose active or maintenance.'}
        )

    def test_patch_room_status_404(self):
        response = self.client.patch(
            '/api/rooms/9999', {'status': 'active'}, format='json'
        )
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {'error': 'Lab was not found.'})


class DashboardTests(StaffTestCase):
    def test_dashboard_empty(self):
        response = self.client.get('/api/staff/dashboard')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(
            set(data.keys()),
            {'pending', 'approvedThisWeek', 'utilization', 'busiestHours', 'upcoming'},
        )
        self.assertEqual(data['pending'], 0)
        self.assertEqual(data['approvedThisWeek'], 0)
        self.assertEqual(data['utilization'], 0)
        self.assertEqual(len(data['busiestHours']), 12)
        self.assertEqual(data['busiestHours'][0], {'hour': 7, 'value': 0})
        self.assertEqual(data['busiestHours'][-1], {'hour': 18, 'value': 0})
        self.assertEqual(data['upcoming'], [])

    def test_dashboard_counts(self):
        # Pending reservation
        self.make_reservation(status=Reservation.Status.PENDING)
        # Approved this week (WEEK_MONDAY is within current week)
        self.make_reservation(
            request_date=WEEK_MONDAY, status=Reservation.Status.APPROVED,
            start_time='08:00', end_time='09:00',
        )
        # Approved next week: not counted in approvedThisWeek
        self.make_reservation(
            request_date=NEXT_MONDAY, status=Reservation.Status.APPROVED,
            start_time='08:00', end_time='09:00',
        )
        # Approved today on room2 -> utilization 1/2 rooms = 50%
        self.make_reservation(
            room=self.room2, request_date=TODAY,
            status=Reservation.Status.APPROVED,
            start_time='14:00', end_time='15:00',
        )
        # Approved future at hour 9 -> busiestHours hour 9 gets +1 (plus today's 14:00 -> hour 14)
        self.make_reservation(
            request_date=FUTURE, status=Reservation.Status.APPROVED,
            start_time='09:30', end_time='10:30',
        )
        response = self.client.get('/api/staff/dashboard')
        data = response.json()
        # This week: WEEK_MONDAY and TODAY approvals = 2.
        # NEXT_MONDAY and FUTURE fall outside the current Mon-Sun week.
        self.assertEqual(data['pending'], 1)
        self.assertEqual(data['approvedThisWeek'], 2)
        self.assertEqual(data['utilization'], 50)
        hours = {h['hour']: h['value'] for h in data['busiestHours']}
        self.assertEqual(hours[9], 1)
        self.assertEqual(hours[14], 1)
        self.assertEqual(hours[7], 0)
        # upcoming: approved rows today or later, max 8, row shape
        self.assertLessEqual(len(data['upcoming']), 8)
        for row in data['upcoming']:
            self.assertEqual(
                set(row.keys()),
                {'id', 'userName', 'roomName', 'date', 'startTime',
                 'endTime', 'students', 'purpose', 'declineReason',
                 'classType', 'status'},
            )
            self.assertEqual(row['status'], 'approved')

    def test_dashboard_upcoming_limit(self):
        for i in range(10):
            self.make_reservation(
                request_date=FUTURE + timedelta(days=i),
                status=Reservation.Status.APPROVED,
                start_time='08:00', end_time='09:00',
            )
        data = self.client.get('/api/staff/dashboard').json()
        self.assertEqual(len(data['upcoming']), 8)

    def test_summary_with_requests(self):
        self.make_reservation(request_date=FUTURE, status=Reservation.Status.APPROVED)
        self.make_reservation(request_date=FUTURE, status=Reservation.Status.PENDING,
                              start_time='13:00', end_time='14:00')
        # Past-dated rows are not "upcoming".
        self.make_reservation(request_date=TODAY - timedelta(days=1),
                              status=Reservation.Status.APPROVED)
        response = self.client.get('/api/staff/summary')
        self.assertEqual(response.status_code, 200)
        text = response.json()['text']
        self.assertIn('1 of 2 upcoming reservation requests are approved', text)

    def test_summary_empty(self):
        response = self.client.get('/api/staff/summary')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json()['text'],
            'No upcoming reservation requests yet. New requests will appear '
            'here for staff review.',
        )
