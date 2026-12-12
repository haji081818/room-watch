from datetime import datetime, time, timedelta
from unittest import mock
from zoneinfo import ZoneInfo

from django.test import TestCase
from django.utils import timezone

from . import services as s
from .models import ClassSchedule, Reservation, Room, User

T = lambda h, m=0: time(h, m)


def future_day(weeks=1):
    return timezone.localdate() + timedelta(days=7 * weeks)


class Base(TestCase):
    def setUp(self):
        self.day = future_day()
        self.dow = self.day.isoweekday()
        self.lab1 = Room.objects.create(room_number="Lab 301", seats=40, computers=40, capacity=40)
        self.lab2 = Room.objects.create(room_number="Lab 302", seats=30, computers=28, capacity=30)
        self.lab3 = Room.objects.create(room_number="Lab 303", seats=32, computers=32, capacity=32)
        self.faculty = User.objects.create_user(
            username="f1", email="faculty1@roomwatch.test", password="faculty123", full_name="Faculty One", role="faculty"
        )
        self.staff = User.objects.create_user(
            username="s1", email="staff@roomwatch.test", password="staff123", full_name="Staff One", role="staff"
        )

    def klass(self, room, start, end, section="Programming 1", dow=None):
        return ClassSchedule.objects.create(
            room=room, section=section, student_count=30, day_of_week=dow or self.dow,
            start_time=start, end_time=end, semester="1st", school_year="2026-2027",
        )

    def reserve(self, room, start, end, status="approved", user=None, students=20):
        return Reservation.objects.create(
            user=user or self.faculty, room=room, request_date=self.day, start_time=start,
            end_time=end, student_count=students, status=status,
        )


class AvailabilityTests(Base):
    def test_free_gap_logic(self):
        blocks = [{"start": 450, "end": 540}, {"start": 600, "end": 720}, {"start": 900, "end": 960}]
        self.assertEqual(s.free_gap(blocks, 780, 840), (720, 900))
        self.assertIsNone(s.free_gap(blocks, 660, 780))           # overlaps 10-12 class
        self.assertEqual(s.free_gap(blocks, 540, 600), (540, 600))  # back-to-back is allowed
        self.assertIsNone(s.free_gap(blocks, 400, 500))           # before opening
        self.assertIsNone(s.free_gap([], 600, 600))               # empty window

    def test_class_blocks_only_its_own_weekday(self):
        self.klass(self.lab1, T(13), T(15), dow=self.dow)
        self.klass(self.lab2, T(13), T(15), dow=self.dow % 7 + 1)  # a different weekday
        ids = [f["room"].pk for f in s.find_free_rooms(self.day, 13 * 60, 14 * 60, 20)]
        self.assertNotIn(self.lab1.pk, ids)
        self.assertIn(self.lab2.pk, ids)

    def test_approved_blocks_but_pending_does_not(self):
        self.reserve(self.lab1, T(13), T(15), "approved")
        self.reserve(self.lab2, T(13), T(15), "pending")
        ids = [f["room"].pk for f in s.find_free_rooms(self.day, 13 * 60, 14 * 60, 20)]
        self.assertNotIn(self.lab1.pk, ids)
        self.assertIn(self.lab2.pk, ids)

    def test_seats_filter(self):
        ids = [f["room"].pk for f in s.find_free_rooms(self.day, 13 * 60, 14 * 60, 35)]
        self.assertEqual(ids, [self.lab1.pk])

    def test_maintenance_room_is_skipped(self):
        under_repair = lambda room: "maintenance" if room.pk == self.lab1.pk else "active"
        with mock.patch.object(s, "room_status", side_effect=under_repair):
            ids = [f["room"].pk for f in s.find_free_rooms(self.day, 13 * 60, 14 * 60, 20)]
        self.assertNotIn(self.lab1.pk, ids)

    def test_recommend_ranks_closest_fit_first(self):
        out = s.recommend_rooms(self.day, "13:00", "14:00", 28)
        self.assertEqual([r["name"] for r in out], ["Lab 302", "Lab 303", "Lab 301"])
        self.assertEqual(out[0]["freeFrom"], "07:00:00")
        self.assertIn("Closest fit", out[0]["reason"])
        self.assertEqual(set(out[0]), {"id", "name", "seats", "computers", "freeFrom", "freeUntil", "reason"})

    def test_recommend_rejects_bad_input(self):
        with self.assertRaises(s.RuleError):
            s.recommend_rooms(self.day, "14:00", "13:00", 10)
        with self.assertRaises(s.RuleError):
            s.recommend_rooms(self.day, "06:00", "08:00", 10)
        with self.assertRaises(s.RuleError):
            s.recommend_rooms(timezone.localdate() - timedelta(days=1), "10:00", "11:00", 10)


class BoardTests(Base):
    def test_states_at_a_fixed_time(self):
        manila = ZoneInfo("Asia/Manila")
        now = datetime(self.day.year, self.day.month, self.day.day, 13, 30, tzinfo=manila)
        self.klass(self.lab1, T(13), T(15), section="Databases")
        self.reserve(self.lab2, T(13), T(14), "approved")
        self.klass(self.lab3, T(16), T(17))
        board = {b["name"]: b for b in s.availability_board(now)}
        self.assertEqual((board["Lab 301"]["state"], board["Lab 301"]["note"]), ("inuse", "Databases until 3:00 PM"))
        self.assertEqual((board["Lab 302"]["state"], board["Lab 302"]["badge"]), ("reserved", "Reserved"))
        self.assertEqual((board["Lab 303"]["state"], board["Lab 303"]["note"]), ("free", "Free until 4:00 PM"))
        total = sum(seg["end"] - seg["start"] for seg in board["Lab 301"]["timeline"])
        self.assertEqual(total, 12 * 60)  # the bar always covers 7 AM - 7 PM


class ScheduleTests(Base):
    def test_overlap_is_blocked_but_adjacent_is_fine(self):
        existing = self.klass(self.lab1, T(10), T(12), section="Web Dev")
        with self.assertRaisesMessage(s.RuleError, "overlaps with Web Dev"):
            s.validate_schedule(self.lab1.pk, self.dow, "11:00", "13:00")
        s.validate_schedule(self.lab1.pk, self.dow, "12:00", "13:00")          # adjacent
        s.validate_schedule(self.lab2.pk, self.dow, "11:00", "13:00")          # other lab
        s.validate_schedule(self.lab1.pk, self.dow % 7 + 1, "11:00", "13:00")  # other day
        s.validate_schedule(self.lab1.pk, self.dow, "10:30", "11:30", exclude_id=existing.pk)  # editing itself

    def test_schedule_bounds(self):
        with self.assertRaises(s.RuleError):
            s.validate_schedule(self.lab1.pk, self.dow, "06:00", "08:00")
        with self.assertRaises(s.RuleError):
            s.validate_schedule(self.lab1.pk, self.dow, "09:00", "08:00")


class ReservationTests(Base):
    def test_create_pending_and_staff_cannot_request(self):
        res = s.create_reservation(self.faculty, self.lab1.pk, self.day, "14:00", "16:00", 28, "Computer Lab")
        self.assertEqual(res.status, "pending")
        with self.assertRaises(s.RuleError) as cm:
            s.create_reservation(self.staff, self.lab1.pk, self.day, "14:00", "16:00", 28)
        self.assertEqual(cm.exception.status, 403)

    def test_taken_lab_and_small_lab_are_refused(self):
        self.reserve(self.lab1, T(14), T(16), "approved")
        with self.assertRaises(s.RuleError) as cm:
            s.create_reservation(self.faculty, self.lab1.pk, self.day, "15:00", "17:00", 20)
        self.assertEqual(cm.exception.status, 409)
        with self.assertRaisesMessage(s.RuleError, "enough seats"):
            s.create_reservation(self.faculty, self.lab2.pk, self.day, "09:00", "10:00", 99)

    def test_approve_rechecks_and_blocks_the_second_request(self):
        a = s.create_reservation(self.faculty, self.lab1.pk, self.day, "14:00", "16:00", 20)
        b = s.create_reservation(self.faculty, self.lab1.pk, self.day, "15:00", "17:00", 20)  # both pending: allowed
        self.assertEqual(s.decide_reservation(a.pk, "approved").status, "approved")
        with self.assertRaises(s.RuleError) as cm:
            s.decide_reservation(b.pk, "approved")
        self.assertEqual(cm.exception.status, 409)
        self.assertEqual(s.decide_reservation(b.pk, "declined").status, "declined")
        with self.assertRaisesMessage(s.RuleError, "already handled"):
            s.decide_reservation(b.pk, "approved")

    def test_approve_fails_if_a_class_was_added_meanwhile(self):
        a = s.create_reservation(self.faculty, self.lab1.pk, self.day, "14:00", "16:00", 20)
        self.klass(self.lab1, T(13), T(15))
        with self.assertRaises(s.RuleError):
            s.decide_reservation(a.pk, "approved")

    def test_cancel_only_by_owner_and_frees_the_lab(self):
        res = s.create_reservation(self.faculty, self.lab1.pk, self.day, "14:00", "16:00", 20)
        s.decide_reservation(res.pk, "approved")
        other = User.objects.create_user(username="f2", email="f2@x.test", password="x", full_name="F2", role="faculty")
        with self.assertRaises(s.RuleError):
            s.cancel_reservation(res.pk, other)
        self.assertEqual(s.cancel_reservation(res.pk, self.faculty).status, "cancelled")
        ids = [f["room"].pk for f in s.find_free_rooms(self.day, 14 * 60, 16 * 60, 20)]
        self.assertIn(self.lab1.pk, ids)
        with self.assertRaises(s.RuleError):
            s.cancel_reservation(res.pk, self.faculty)  # already cancelled


class StatsAndLoginTests(Base):
    def test_dashboard_numbers(self):
        monday, _ = s._week_bounds(timezone.localdate())
        self.klass(self.lab1, T(8), T(10), dow=1)                  # 2 h class
        week_day = monday                                         # an approved booking this week, 8-9
        Reservation.objects.create(user=self.faculty, room=self.lab1, request_date=week_day,
                                   start_time=T(8), end_time=T(9), student_count=10, status="approved")
        Reservation.objects.create(user=self.faculty, room=self.lab2, request_date=week_day,
                                   start_time=T(8), end_time=T(9), student_count=10, status="pending")
        st = s.dashboard_stats()
        self.assertEqual(st["pending"], 1)
        self.assertEqual(st["approvedThisWeek"], 1)
        by_hour = {h["hour"]: h["value"] for h in st["busiestHours"]}
        self.assertEqual(by_hour[8], 2.0)   # class + booking
        self.assertEqual(by_hour[9], 1.0)   # class only
        self.assertEqual(by_hour[12], 0)
        self.assertEqual(len(st["busiestHours"]), 12)
        self.assertEqual(st["utilization"], round(3 / (3 * 12 * 6) * 100))
        self.assertIn("busiest around 8:00 AM", s.plain_summary(st))

    def test_empty_dashboard(self):
        st = s.dashboard_stats()
        self.assertEqual((st["pending"], st["utilization"]), (0, 0))
        self.assertIn("No lab usage", s.plain_summary(st))

    def test_login_by_email(self):
        self.assertEqual(s.authenticate_by_email("Faculty1@RoomWatch.test ", "faculty123"), self.faculty)
        self.assertIsNone(s.authenticate_by_email("faculty1@roomwatch.test", "wrong"))
        self.assertIsNone(s.authenticate_by_email("nobody@roomwatch.test", "x"))
