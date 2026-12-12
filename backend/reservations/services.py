"""RoomWatch business logic: availability, overlap checks, reservation rules, dashboard numbers.

Plain functions. Views call these, and they know nothing about requests or responses,
so they work the same from a DRF view, the admin, or a test.

Return shapes use the same key names the React frontend reads (freeFrom, approvedThisWeek...),
so a view can usually pass the result straight to JsonResponse / Response.

Rules a view should translate: a RuleError carries a message that is safe to show the user
and a suggested HTTP status in `.status`.

Optional settings (config/settings.py):
    TIME_ZONE = "Asia/Manila"        # so "today" and "now" are Philippine time
    CURRENT_SCHOOL_YEAR = "2026-2027"  # only schedules of this school year / semester count
    CURRENT_SEMESTER = "1st"
"""
from collections import defaultdict
from datetime import date, datetime, time, timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from .models import ClassSchedule, Reservation, Room

OPEN = 7 * 60    # labs open 7:00 AM (minutes since midnight)
CLOSE = 19 * 60  # labs close 7:00 PM
CANCELLED = "cancelled"  # not in Kent's Status choices yet; see MODEL_CHANGES_FOR_KENT.md
ACTIVE = "active"
MAINTENANCE = "maintenance"


class RuleError(Exception):
    """A rule was broken. str(error) is a message to show the user; .status is a suggested HTTP code."""

    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


# --------------------------------------------------------------------------- small helpers

def to_min(t):
    return t.hour * 60 + t.minute


def to_time(minutes):
    return time(minutes // 60, minutes % 60)


def to_time_str(minutes):
    return f"{minutes // 60:02d}:{minutes % 60:02d}:00"


def overlaps(a_start, a_end, b_start, b_end):
    """Two ranges overlap when each starts before the other ends. Back-to-back is allowed."""
    return a_start < b_end and b_start < a_end


def parse_date(value):
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except ValueError:
        raise RuleError("Enter a valid date.")


def parse_time(value):
    if isinstance(value, time):
        return value
    text = str(value)
    for fmt in ("%H:%M:%S", "%H:%M"):
        try:
            return datetime.strptime(text, fmt).time()
        except ValueError:
            continue
    raise RuleError("Enter a valid time.")


def room_status(room):
    """'active' or 'maintenance'. Kent's Room has no status column yet, so default to active."""
    return getattr(room, "status", ACTIVE)


def _has_field(model, name):
    return any(f.name == name for f in model._meta.get_fields())


def _now():
    return timezone.localtime()


def _today():
    return timezone.localdate()


def _schedules():
    """Weekly classes that count: this school year and semester if the settings name them."""
    qs = ClassSchedule.objects.all()
    year = getattr(settings, "CURRENT_SCHOOL_YEAR", None)
    sem = getattr(settings, "CURRENT_SEMESTER", None)
    if year:
        qs = qs.filter(school_year=year)
    if sem:
        qs = qs.filter(semester=sem)
    return qs


# --------------------------------------------------------------------------- availability

def busy_blocks(day, ignore_reservation_id=None):
    """{room_id: [block, ...]} sorted by start. A block is a dict with kind, start, end, label.

    Busy = weekly classes on that weekday + APPROVED reservations on that date.
    Pending requests do not block a lab.
    """
    blocks = defaultdict(list)
    for c in _schedules().filter(day_of_week=day.isoweekday()):
        blocks[c.room_id].append(
            {"kind": "class", "start": to_min(c.start_time), "end": to_min(c.end_time), "label": c.section}
        )
    approved = Reservation.objects.filter(request_date=day, status=Reservation.Status.APPROVED)
    if ignore_reservation_id:
        approved = approved.exclude(pk=ignore_reservation_id)
    for r in approved:
        blocks[r.room_id].append(
            {"kind": "reserved", "start": to_min(r.start_time), "end": to_min(r.end_time), "label": "Reserved"}
        )
    for lst in blocks.values():
        lst.sort(key=lambda b: b["start"])
    return blocks


def free_gap(blocks, start, end):
    """The free stretch (inside 7 AM - 7 PM) around [start, end] as (from, until), or None if not free."""
    if start < OPEN or end > CLOSE or end <= start:
        return None
    if any(overlaps(start, end, b["start"], b["end"]) for b in blocks):
        return None
    free_from, free_until = OPEN, CLOSE
    for b in blocks:
        if b["end"] <= start:
            free_from = max(free_from, b["end"])
        if b["start"] >= end:
            free_until = min(free_until, b["start"])
    return free_from, free_until


def is_room_free(room, day, start, end, ignore_reservation_id=None):
    """True if this room is active and nothing overlaps [start, end] (minutes) on that date."""
    if room_status(room) != ACTIVE:
        return False
    blocks = busy_blocks(day, ignore_reservation_id).get(room.pk, [])
    return free_gap(blocks, start, end) is not None


def find_free_rooms(day, start, end, students):
    """Active rooms with enough seats and no overlap. start/end are minutes since midnight."""
    blocks = busy_blocks(day)
    found = []
    for room in Room.objects.filter(seats__gte=students).order_by("room_number"):
        if room_status(room) != ACTIVE:
            continue
        gap = free_gap(blocks.get(room.pk, []), start, end)
        if gap:
            found.append({"room": room, "free_from": gap[0], "free_until": gap[1]})
    return found


def validate_window(day, start, end):
    """Common checks for a search or request: order, opening hours, not in the past."""
    if end <= start:
        raise RuleError("End time must be after the start time.")
    if start < OPEN or end > CLOSE:
        raise RuleError("Labs are open from 7:00 AM to 7:00 PM.")
    if day < _today():
        raise RuleError("Pick today or a future date.")


def recommend_rooms(day, start, end, students):
    """Free labs ranked best fit first, with a one-line reason each (rule-based).

    This is the list the AI step receives: the database has already confirmed every lab in it.
    The AI may reorder it and rewrite `reason`, but must not add labs.
    """
    day, start, end = parse_date(day), parse_time(start), parse_time(end)
    start_m, end_m = to_min(start), to_min(end)
    students = int(students)
    if students < 1:
        raise RuleError("Enter the number of students.")
    validate_window(day, start_m, end_m)

    free = find_free_rooms(day, start_m, end_m, students)
    free.sort(
        key=lambda f: (f["room"].seats - students, -(f["free_until"] - f["free_from"]))
    )
    out = []
    for i, f in enumerate(free):
        r = f["room"]
        reason = f"Fits {students} students with {r.seats - students} spare seats"
        if r.computers >= students:
            reason += " and a computer for every student."
        else:
            reason += f", but only {r.computers} computers ({students - r.computers} students would share)."
        reason += " Closest fit for your group size." if i == 0 else " Also free for your whole time."
        out.append(
            {
                "id": r.pk,
                "name": r.room_number,
                "seats": r.seats,
                "computers": r.computers,
                "freeFrom": to_time_str(f["free_from"]),
                "freeUntil": to_time_str(f["free_until"]),
                "reason": reason,
            }
        )
    return out


def _clock(m):
    h = m // 60
    return f"{h % 12 or 12}:{m % 60:02d} {'AM' if h < 12 else 'PM'}"


def _timeline(blocks):
    """The 7 AM - 7 PM bar as [{state, start, end}] covering the whole day."""
    segs, cursor = [], OPEN
    for b in blocks:
        s, e = max(b["start"], cursor), min(b["end"], CLOSE)
        if e <= s:
            continue
        if s > cursor:
            segs.append({"state": "free", "start": cursor, "end": s})
        segs.append({"state": "reserved" if b["kind"] == "reserved" else "busy", "start": s, "end": e})
        cursor = e
    if cursor < CLOSE:
        segs.append({"state": "free", "start": cursor, "end": CLOSE})
    return segs


def availability_board(now=None):
    """Today's status of every lab: Free / In use / Reserved / Maintenance, with the next free time."""
    now = now or _now()
    today, minute = now.date(), now.hour * 60 + now.minute
    blocks = busy_blocks(today)
    board = []
    for room in Room.objects.order_by("room_number"):
        mine = blocks.get(room.pk, [])
        base = {
            "id": room.pk,
            "name": room.room_number,
            "seats": room.seats,
            "computers": room.computers,
            "timeline": _timeline(mine),
        }
        if room_status(room) != ACTIVE:
            board.append(
                {**base, "state": "maintenance", "badge": "Maintenance", "note": "Closed for maintenance",
                 "timeline": [{"state": "busy", "start": OPEN, "end": CLOSE}]}
            )
            continue
        current = next((b for b in mine if b["start"] <= minute < b["end"]), None)
        if current:
            reserved = current["kind"] == "reserved"
            board.append(
                {**base, "state": "reserved" if reserved else "inuse",
                 "badge": "Reserved" if reserved else "In use",
                 "note": f"{'Reserved' if reserved else current['label']} until {_clock(current['end'])}"}
            )
            continue
        nxt = next((b for b in mine if b["start"] > minute), None)
        board.append(
            {**base, "state": "free", "badge": "Free",
             "note": f"Free until {_clock(nxt['start'])}" if nxt else "Free for the rest of the day"}
        )
    return board


# --------------------------------------------------------------------------- class schedules

def find_schedule_conflict(room_id, day_of_week, start, end, exclude_id=None, school_year=None, semester=None):
    """The class that overlaps this one in the same lab, weekday (and semester), or None."""
    qs = ClassSchedule.objects.filter(room_id=room_id, day_of_week=day_of_week)
    if exclude_id:
        qs = qs.exclude(pk=exclude_id)
    if school_year:
        qs = qs.filter(school_year=school_year)
    if semester:
        qs = qs.filter(semester=semester)
    s, e = to_min(start), to_min(end)
    return next((c for c in qs if overlaps(s, e, to_min(c.start_time), to_min(c.end_time))), None)


def validate_schedule(room_id, day_of_week, start, end, exclude_id=None, school_year=None, semester=None):
    """Raise RuleError unless the class is well-formed and does not overlap another class."""
    start, end = parse_time(start), parse_time(end)
    if not 1 <= int(day_of_week) <= 7:
        raise RuleError("Pick a day.")
    if to_min(end) <= to_min(start):
        raise RuleError("End time must be after the start time.")
    if to_min(start) < OPEN or to_min(end) > CLOSE:
        raise RuleError("Classes must be between 7:00 AM and 7:00 PM.")
    clash = find_schedule_conflict(room_id, int(day_of_week), start, end, exclude_id, school_year, semester)
    if clash:
        raise RuleError(f"That time overlaps with {clash.section}.")
    return start, end


# --------------------------------------------------------------------------- reservations

def create_reservation(user, room_id, day, start, end, students, class_type=None):
    """A student or faculty member requests a lab. Saved as pending. Raises RuleError if refused."""
    if getattr(user, "role", None) == "staff":
        raise RuleError("Staff approve requests; they cannot make them.", 403)
    day, start, end = parse_date(day), parse_time(start), parse_time(end)
    start_m, end_m = to_min(start), to_min(end)
    try:
        students = int(students)
    except (TypeError, ValueError):
        students = 0
    if students < 1:
        raise RuleError("Enter the number of students.")
    validate_window(day, start_m, end_m)

    with transaction.atomic():
        try:
            room = Room.objects.select_for_update().get(pk=room_id)
        except Room.DoesNotExist:
            raise RuleError("Lab not found.", 404)
        if room.seats < students:
            raise RuleError("That lab does not have enough seats.")
        if not is_room_free(room, day, start_m, end_m):
            raise RuleError("Sorry, that lab was just taken for that time. Search again.", 409)
        fields = {}
        if class_type and _has_field(Reservation, "class_type"):
            fields["class_type"] = str(class_type)[:50]
        return Reservation.objects.create(
            user=user, room=room, request_date=day, start_time=start, end_time=end,
            student_count=students, status=Reservation.Status.PENDING, **fields,
        )


def decide_reservation(reservation_id, status):
    """Staff approve or decline a pending request. Approval re-checks that the lab is still free."""
    if status not in (Reservation.Status.APPROVED, Reservation.Status.DECLINED):
        raise RuleError("Invalid decision.")
    with transaction.atomic():
        try:
            res = Reservation.objects.select_for_update().get(pk=reservation_id)
        except Reservation.DoesNotExist:
            raise RuleError("Request not found.", 404)
        if res.status != Reservation.Status.PENDING:
            raise RuleError("That request was already handled.", 409)
        if status == Reservation.Status.APPROVED:
            # lock the room row so two approvals for the same lab cannot run side by side
            room = Room.objects.select_for_update().get(pk=res.room_id)
            if not is_room_free(room, res.request_date, to_min(res.start_time), to_min(res.end_time), res.pk):
                raise RuleError("That lab is no longer free at that time, so it cannot be approved.", 409)
        res.status = status
        res.save(update_fields=["status"])
        return res


def cancel_reservation(reservation_id, user):
    """The person who made a pending or approved request cancels it."""
    try:
        res = Reservation.objects.get(pk=reservation_id, user=user)
    except Reservation.DoesNotExist:
        raise RuleError("Request not found.", 404)
    if res.status not in (Reservation.Status.PENDING, Reservation.Status.APPROVED):
        raise RuleError("This request cannot be cancelled.", 409)
    res.status = CANCELLED
    res.save(update_fields=["status"])
    return res


# --------------------------------------------------------------------------- staff dashboard

def _week_bounds(today):
    monday = today - timedelta(days=today.weekday())
    return monday, monday + timedelta(days=6)


def dashboard_stats(today=None):
    """Numbers for the staff dashboard.

    utilization      % of the week's lab time that is booked: weekly classes + approved reservations
                     this week, divided by (active labs x 12 open hours x 6 days).
    busiestHours     hours booked per hour of the day over the same week (classes + approved).
    """
    today = today or _today()
    monday, sunday = _week_bounds(today)
    approved_week = list(
        Reservation.objects.filter(
            status=Reservation.Status.APPROVED, request_date__range=(monday, sunday)
        )
    )
    per_hour = defaultdict(float)
    booked_minutes = 0
    for row in list(_schedules()) + approved_week:
        s, e = to_min(row.start_time), to_min(row.end_time)
        booked_minutes += max(0, e - s)
        for h in range(OPEN // 60, CLOSE // 60):
            overlap = min(e, (h + 1) * 60) - max(s, h * 60)
            if overlap > 0:
                per_hour[h] += overlap / 60

    active_rooms = sum(1 for r in Room.objects.all() if room_status(r) == ACTIVE)
    capacity_hours = max(active_rooms, 1) * ((CLOSE - OPEN) / 60) * 6
    utilization = min(100, round(booked_minutes / 60 / capacity_hours * 100))

    upcoming = list(
        Reservation.objects.filter(status=Reservation.Status.APPROVED, request_date__gte=today)
        .select_related("user", "room").order_by("request_date", "start_time")[:10]
    )
    return {
        "pending": Reservation.objects.filter(status=Reservation.Status.PENDING).count(),
        "approvedThisWeek": len(approved_week),
        "utilization": utilization,
        "busiestHours": [
            {"hour": h, "value": round(per_hour.get(h, 0), 1)} for h in range(OPEN // 60, CLOSE // 60)
        ],
        "upcoming": upcoming,
    }


def plain_summary(stats):
    """A short usage sentence from dashboard_stats(). Rule-based; the AI teammate can replace it."""
    peak = max(stats["busiestHours"], key=lambda h: h["value"])
    pending = stats["pending"]
    waiting = "1 request is" if pending == 1 else f"{pending} requests are"
    if peak["value"] == 0:
        return f"No lab usage is booked yet. {waiting} waiting for a decision."
    h = peak["hour"]
    label = f"{h % 12 or 12}:00 {'AM' if h < 12 else 'PM'}"
    n = stats["approvedThisWeek"]
    return (
        f"Labs are busiest around {label}. Overall utilization is {stats['utilization']}%, with "
        f"{n} reservation{'' if n == 1 else 's'} approved this week and {waiting} waiting for a decision."
    )


# --------------------------------------------------------------------------- login

def authenticate_by_email(email, password):
    """The frontend logs in with email, but Django's default login uses username. Returns the user or None."""
    User = get_user_model()
    user = User.objects.filter(email__iexact=str(email).strip()).first()
    if user and user.is_active and user.check_password(password):
        return user
    return None
