from datetime import timedelta

from django.conf import settings
from django.db.models import Count, Q
from django.db.models.functions import ExtractHour
from django.utils import timezone

from reservations.models import ClassSchedule, Reservation, Room

from .timeutil import (
    BUSINESS_CLOSE,
    BUSINESS_OPEN,
    has_overlap,
    minutes_to_time,
    minutes_to_time_obj,
    readable_time,
    time_to_minutes,
)

ACTIVE_RESERVATION_STATUSES = [Reservation.Status.PENDING, Reservation.Status.APPROVED]
BLOCKING_RESERVATION_STATUSES = [Reservation.Status.APPROVED]


def room_payload(room):
    return {
        'id': room.room_id,
        'name': room.room_number,
        'seats': room.seats,
        'computers': room.computers,
        'status': room.status,
    }


def blocks_for(room, day, skip_id=None, include_pending=True):
    """Class and reservation blocks for a room on a date, as minute ranges.

    Classes come only from the current semester and school year.
    """
    classes = ClassSchedule.objects.filter(
        room=room,
        day_of_week=day.isoweekday(),
        semester=settings.CURRENT_SEMESTER,
        school_year=settings.CURRENT_SCHOOL_YEAR,
    ).order_by('start_time')

    statuses = (
        ACTIVE_RESERVATION_STATUSES if include_pending else BLOCKING_RESERVATION_STATUSES
    )
    reservations = Reservation.objects.filter(
        room=room, request_date=day, status__in=statuses
    ).order_by('start_time')
    if skip_id is not None:
        reservations = reservations.exclude(reserve_id=skip_id)

    blocks = [
        {
            'start': time_to_minutes(item.start_time),
            'end': time_to_minutes(item.end_time),
            'state': 'inuse',
        }
        for item in classes
    ]
    blocks += [
        {
            'start': time_to_minutes(item.start_time),
            'end': time_to_minutes(item.end_time),
            'state': 'reserved' if item.status == Reservation.Status.APPROVED else 'inuse',
        }
        for item in reservations
    ]
    blocks.sort(key=lambda block: block['start'])
    return blocks


def room_availability(room, day):
    """Port of roomAvailability() in server.js."""
    blocks = blocks_for(room, day, include_pending=False)
    opening = BUSINESS_OPEN
    closing = BUSINESS_CLOSE
    is_today = day == timezone.localdate()
    if is_today:
        now_time = timezone.localtime().time()
        now = time_to_minutes(now_time)
        now = max(opening, min(now, closing))
    else:
        now = opening

    active = next(
        (
            block
            for block in blocks
            if block['start'] <= now < block['end']
        ),
        None,
    )
    state = (
        'maintenance'
        if room.status == Room.Status.MAINTENANCE
        else (active['state'] if active else 'free')
    )

    next_open = now
    for block in blocks:
        start = max(opening, block['start'])
        end = min(closing, block['end'])
        if end <= next_open:
            continue
        if start > next_open:
            break
        next_open = max(next_open, end)

    next_block = next(
        (
            block
            for block in blocks
            if next_open <= block['start'] < closing
        ),
        None,
    )

    timeline = []
    cursor = opening
    for block in blocks:
        start = max(opening, block['start'])
        end = min(closing, block['end'])
        if start > cursor:
            timeline.append({'start': cursor, 'end': start, 'state': 'free'})
        if end > start:
            timeline.append({'start': start, 'end': end, 'state': block['state']})
        cursor = max(cursor, end)
    if cursor < closing:
        timeline.append({'start': cursor, 'end': closing, 'state': 'free'})

    if state == 'free':
        label = 'Free now' if is_today else 'Free at opening'
    elif state == 'reserved':
        label = 'Reserved now' if is_today else 'Reserved at opening'
    elif state == 'maintenance':
        label = 'Under maintenance'
    else:
        label = 'In use now' if is_today else 'In use at opening'

    if state == 'maintenance':
        note = 'Unavailable while this lab is under maintenance'
    elif state == 'free':
        note = (
            f'Free until {readable_time(next_block["start"])}'
            if next_block
            else 'Free for the rest of the day'
        )
    elif next_open < closing:
        note = (
            f'Available {readable_time(next_open)} to {readable_time(next_block["start"])}'
            if next_block
            else f'Available {readable_time(next_open)} to {readable_time(closing)}'
        )
    else:
        note = 'No more openings today'

    return {
        **room_payload(room),
        'state': state,
        'badge': label,
        'note': note,
        'nextAvailableAt': minutes_to_time(next_open) if next_open < closing else None,
        'timeline': timeline,
    }


def reservation_row(reservation):
    """The reservation row shape from the API contract."""
    return {
        'id': reservation.reserve_id,
        'userName': reservation.user.full_name,
        'roomName': reservation.room.room_number,
        'date': reservation.request_date.isoformat(),
        'startTime': reservation.start_time.strftime('%H:%M:%S'),
        'endTime': reservation.end_time.strftime('%H:%M:%S'),
        'students': reservation.student_count,
        'classType': 'Computer Lab',
        'status': reservation.status,
    }


def schedule_row(item):
    return {
        'id': item.schedule_id,
        'roomId': item.room_id,
        'day': item.day_of_week,
        'startTime': item.start_time.strftime('%H:%M:%S'),
        'endTime': item.end_time.strftime('%H:%M:%S'),
        'subject': item.section,
        'instructor': item.instructor,
    }


def schedule_conflict(room, day, start, end, exclude_id=None):
    """True when a class at (day, start-end minutes) hits another class in the
    same room/day or an approved reservation on a matching future weekday."""
    classes = ClassSchedule.objects.filter(room=room, day_of_week=day)
    if exclude_id is not None:
        classes = classes.exclude(schedule_id=exclude_id)
    if classes.filter(
        start_time__lt=minutes_to_time_obj(end),
        end_time__gt=minutes_to_time_obj(start),
    ).exists():
        return True

    today = timezone.localdate()
    candidates = Reservation.objects.filter(
        room=room,
        status=Reservation.Status.APPROVED,
        request_date__gte=today,
        start_time__lt=minutes_to_time_obj(end),
        end_time__gt=minutes_to_time_obj(start),
    )
    return any(
        item.request_date.isoweekday() == day
        and time_to_minutes(item.start_time) < end
        and time_to_minutes(item.end_time) > start
        for item in candidates
    )


def staff_dashboard():
    today = timezone.localdate()
    week_start = today - timedelta(days=today.isoweekday() - 1)
    week_end = week_start + timedelta(days=6)

    pending = Reservation.objects.filter(status=Reservation.Status.PENDING).count()
    approved_this_week = Reservation.objects.filter(
        status=Reservation.Status.APPROVED,
        request_date__gte=week_start,
        request_date__lte=week_end,
    ).count()

    room_total = Room.objects.count()
    booked_rooms = (
        Reservation.objects.filter(
            status=Reservation.Status.APPROVED, request_date=today
        )
        .values('room_id')
        .distinct()
        .count()
    )
    utilization = (
        round(booked_rooms / room_total * 100) if room_total else 0
    )

    hour_counts = (
        Reservation.objects.filter(
            status=Reservation.Status.APPROVED, request_date__gte=today
        )
        .annotate(hour=ExtractHour('start_time'))
        .values('hour')
        .annotate(total=Count('reserve_id'))
    )
    by_hour = {row['hour']: row['total'] for row in hour_counts}
    busiest_hours = [
        {'hour': hour, 'value': by_hour.get(hour, 0)} for hour in range(7, 19)
    ]

    upcoming = (
        Reservation.objects.select_related('user', 'room')
        .filter(status=Reservation.Status.APPROVED, request_date__gte=today)
        .order_by('request_date', 'start_time')[:8]
    )

    return {
        'pending': pending,
        'approvedThisWeek': approved_this_week,
        'utilization': utilization,
        'busiestHours': busiest_hours,
        'upcoming': [reservation_row(item) for item in upcoming],
    }


def staff_summary():
    today = timezone.localdate()
    stats = Reservation.objects.filter(request_date__gte=today).aggregate(
        total=Count('reserve_id'),
        approved=Count('reserve_id', filter=Q(status=Reservation.Status.APPROVED)),
        pending=Count('reserve_id', filter=Q(status=Reservation.Status.PENDING)),
    )
    total = stats['total']
    approved = stats['approved']
    return {
        'text': (
            f'{approved} of {total} upcoming reservation requests are approved. '
            'Staff can review the remaining requests in the dashboard.'
            if total
            else 'No upcoming reservation requests yet. New requests will '
                 'appear here for staff review.'
        )
    }


def recommend(day, start, end, students, free_from, free_until):
    """Port of the recommendations logic in server.js. start/end are minutes;
    free_from/free_until echo the raw request times."""
    options = []
    rooms = Room.objects.all()
    for room in rooms:
        if (
            room.status != Room.Status.ACTIVE
            or room.seats < students
            or room.computers < students
        ):
            continue
        blocks = blocks_for(room, day, include_pending=True)
        if has_overlap(blocks, start, end):
            continue
        capacity = min(room.seats, room.computers)
        options.append({
            'id': room.room_id,
            'name': room.room_number,
            'seats': room.seats,
            'computers': room.computers,
            'freeFrom': free_from,
            'freeUntil': free_until,
            'reason': (
                f'{capacity - students} places remain for your group. '
                'The lab is free for your full time slot.'
            ),
            'score': capacity - students,
        })
    options.sort(key=lambda option: option['score'])
    return options
