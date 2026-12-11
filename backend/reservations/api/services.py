from datetime import datetime, timedelta

from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone

from reservations.models import ClassSchedule, Reservation, Room

from .exceptions import ApiError
from .timeutil import (
    BUSINESS_CLOSE,
    BUSINESS_OPEN,
    has_overlap,
    minutes_to_time,
    minutes_to_time_obj,
    readable_time,
    time_to_minutes,
)

ACTIVE_RESERVATION_STATUSES = [
    Reservation.Status.PENDING,
    Reservation.Status.APPROVED,
]


def room_payload(room):
    return {
        'id': room.room_id,
        'name': room.room_number,
        'seats': room.seats,
        'computers': room.computers,
        'status': room.status,
    }


def blocks_for(room, day):
    """Class and reservation blocks for a room on a date.

    Classes come from every schedule for that weekday (matching the Express
    spec); pending and approved reservations both block. Reservation blocks
    carry requesterName/purpose for display on the availability timeline.
    """
    classes = ClassSchedule.objects.filter(
        room=room, day_of_week=day.isoweekday()
    ).order_by('start_time')

    reservations = (
        Reservation.objects.filter(
            room=room,
            request_date=day,
            status__in=ACTIVE_RESERVATION_STATUSES,
        )
        .select_related('user')
        .order_by('start_time')
    )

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
            'state': (
                'reserved'
                if item.status == Reservation.Status.APPROVED
                else 'pending'
            ),
            'requesterName': item.user.full_name,
            'purpose': item.purpose,
        }
        for item in reservations
    ]
    blocks.sort(key=lambda block: block['start'])
    return blocks


def room_availability(room, day):
    """Port of roomAvailability() in the evolved server.js."""
    blocks = blocks_for(room, day)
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
        (block for block in blocks if block['start'] <= now < block['end']),
        None,
    )
    active_state = (
        'inuse' if active and active['state'] == 'reserved' else (
            active['state'] if active else None
        )
    )
    state = (
        'maintenance'
        if room.status == Room.Status.MAINTENANCE
        else (active_state or 'free')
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
    badge_state = (
        next_block['state']
        if state == 'free'
        and next_block
        and next_block['state'] in ('pending', 'reserved')
        else state
    )
    next_block_label = (
        'Reserved'
        if next_block and next_block['state'] == 'reserved'
        else 'Pending approval'
        if next_block and next_block['state'] == 'pending'
        else 'In use'
    )
    next_block_details = (
        {
            'state': next_block['state'],
            'label': next_block_label,
            'start': readable_time(next_block['start']),
            'end': readable_time(next_block['end']),
        }
        if next_block and state != 'maintenance'
        else None
    )
    next_block_note = (
        f"{next_block_details['label']} "
        f"{next_block_details['start']} to {next_block_details['end']}"
        if next_block_details
        else None
    )

    timeline = []
    cursor = opening
    for block in blocks:
        start = max(opening, block['start'])
        end = min(closing, block['end'])
        if start > cursor:
            timeline.append({'start': cursor, 'end': start, 'state': 'free'})
        if end > start:
            segment = {'start': start, 'end': end, 'state': block['state']}
            if block['state'] == 'reserved':
                segment['requesterName'] = block.get('requesterName')
                segment['purpose'] = block.get('purpose')
            timeline.append(segment)
        cursor = max(cursor, end)
    if cursor < closing:
        timeline.append({'start': cursor, 'end': closing, 'state': 'free'})

    if state == 'free':
        if badge_state == 'pending':
            label = 'Pending later'
        elif badge_state == 'reserved':
            label = 'Reserved'
        else:
            label = 'Free now' if is_today else 'Free at opening'
    elif state == 'reserved':
        label = 'Reserved now' if is_today else 'Reserved at opening'
    elif state == 'pending':
        label = (
            'Pending approval now' if is_today
            else 'Pending approval at opening'
        )
    elif state == 'maintenance':
        label = 'Under maintenance'
    else:
        label = 'In use now' if is_today else 'In use at opening'

    if state == 'maintenance':
        note_lead = 'Unavailable while this lab is under maintenance'
    elif state == 'free':
        note_lead = 'Free now' if is_today else 'Free at opening'
    elif next_open < closing:
        if next_block:
            note_lead = (
                f'Available {readable_time(next_open)} to '
                f'{readable_time(next_block["start"])}'
            )
        else:
            note_lead = (
                f'Available {readable_time(next_open)} to '
                f'{readable_time(closing)}'
            )
    else:
        note_lead = 'No more openings today'

    if state == 'maintenance':
        note = note_lead
    elif state == 'free':
        if next_block_note:
            note = f'{note_lead} · Next: {next_block_note}'
        else:
            note = (
                'Free for the rest of the day' if is_today
                else 'Free at opening'
            )
    elif next_open < closing and next_block_note:
        note = f'{note_lead} · Next: {next_block_note}'
    else:
        note = note_lead

    return {
        **room_payload(room),
        'state': state,
        'badgeState': badge_state,
        'badge': label,
        'note': note,
        'noteLead': note_lead,
        'nextBlock': next_block_details,
        'nextAvailableAt': (
            minutes_to_time(next_open) if next_open < closing else None
        ),
        'timeline': timeline,
    }


def upcoming_reservations_by_room(day):
    """First upcoming pending/approved reservation per room after `day`.

    Returns {room_id: {'date', 'start', 'end', 'status'}} matching the
    nextUpcomingReservation field in the availability response.
    """
    rows = (
        Reservation.objects.filter(
            request_date__gt=day,
            status__in=ACTIVE_RESERVATION_STATUSES,
        )
        .order_by('request_date', 'start_time')
        .values('room_id', 'request_date', 'start_time', 'end_time', 'status')
    )
    result = {}
    for row in rows:
        room_id = row['room_id']
        if room_id in result:
            continue
        result[room_id] = {
            'date': row['request_date'].isoformat(),
            'start': readable_time(time_to_minutes(row['start_time'])),
            'end': readable_time(time_to_minutes(row['end_time'])),
            'status': row['status'],
        }
    return result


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
        'purpose': reservation.purpose,
        'declineReason': reservation.decline_reason,
        'classType': 'Computer Lab',
        'status': reservation.status,
    }


def pending_request_row(reservation):
    """Pending reservation row plus the has_clash flag for staff review."""
    return {
        **reservation_row(reservation),
        'has_clash': reservation_has_clash(reservation),
    }


def reservation_has_clash(reservation):
    """True when a class or an approved reservation overlaps this pending one."""
    start = time_to_minutes(reservation.start_time)
    end = time_to_minutes(reservation.end_time)
    weekday = reservation.request_date.isoweekday()

    class_hit = ClassSchedule.objects.filter(
        room_id=reservation.room_id,
        day_of_week=weekday,
        start_time__lt=minutes_to_time_obj(end),
        end_time__gt=minutes_to_time_obj(start),
    ).exists()
    if class_hit:
        return True

    return Reservation.objects.filter(
        room_id=reservation.room_id,
        request_date=reservation.request_date,
        status=Reservation.Status.APPROVED,
    ).exclude(reserve_id=reservation.reserve_id).filter(
        start_time__lt=minutes_to_time_obj(end),
        end_time__gt=minutes_to_time_obj(start),
    ).exists()


def pending_requests():
    reservations = (
        Reservation.objects.select_related('user', 'room')
        .filter(status=Reservation.Status.PENDING)
        .order_by('request_date', 'start_time')
    )
    return [pending_request_row(item) for item in reservations]


def review_reservation(reserve_id, reviewer, new_status, reason=''):
    """Port of reviewReservation() in the evolved server.js.

    Validates the decline reason first (same order as Express), then locks
    the reservation row and re-checks conflicts before approving.
    """
    decline_reason = (
        reason.strip() if new_status == Reservation.Status.DECLINED else None
    )
    if new_status == Reservation.Status.DECLINED and not decline_reason:
        raise ApiError(
            400, 'Provide a reason before declining this request.'
        )
    if decline_reason and len(decline_reason) > 500:
        raise ApiError(
            400, 'The decline reason must be 500 characters or fewer.'
        )

    with transaction.atomic():
        reservation = (
            Reservation.objects.select_for_update()
            .filter(reserve_id=reserve_id)
            .first()
        )
        if (
            reservation is None
            or reservation.status != Reservation.Status.PENDING
        ):
            raise ApiError(400, 'This request is no longer pending.')

        if new_status == Reservation.Status.APPROVED:
            room = (
                Room.objects.select_for_update()
                .filter(room_id=reservation.room_id)
                .first()
            )
            if room is None:
                raise ApiError(400, 'This lab is no longer available.')
            if room.status != Room.Status.ACTIVE:
                raise ApiError(400, 'This lab is under maintenance.')

            class_conflict = ClassSchedule.objects.filter(
                room_id=reservation.room_id,
                day_of_week=reservation.request_date.isoweekday(),
                start_time__lt=reservation.end_time,
                end_time__gt=reservation.start_time,
            ).exists()
            booking_conflict = (
                Reservation.objects.filter(
                    room_id=reservation.room_id,
                    request_date=reservation.request_date,
                    status=Reservation.Status.APPROVED,
                )
                .exclude(reserve_id=reservation.reserve_id)
                .filter(
                    start_time__lt=reservation.end_time,
                    end_time__gt=reservation.start_time,
                )
                .exists()
            )
            if class_conflict or booking_conflict:
                raise ApiError(
                    400,
                    'This request conflicts with another approved '
                    'reservation or class.',
                )

        reservation.status = new_status
        reservation.decline_reason = decline_reason
        reservation.reviewed_by = reviewer
        reservation.reviewed_at = timezone.now()
        reservation.save(
            update_fields=[
                'status',
                'decline_reason',
                'reviewed_by',
                'reviewed_at',
            ]
        )
    return reservation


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


def _clamped_hours(start_minutes, end_minutes):
    """Hours of a block clamped to the 07:00-19:00 business window."""
    return max(0, min(end_minutes, BUSINESS_CLOSE) - max(start_minutes, BUSINESS_OPEN)) / 60


def staff_overview():
    """Port of staffDashboardSnapshot() in the evolved server.js."""
    today = timezone.localdate()
    weekday = today.isoweekday()
    rooms = list(Room.objects.order_by('room_number'))
    labs = [room_availability(room, today) for room in rooms]
    open_rooms = [room for room in rooms if room.status == Room.Status.ACTIVE]
    open_lab_ids = {room.room_id for room in open_rooms}

    pending = Reservation.objects.filter(
        status=Reservation.Status.PENDING
    ).count()
    # Local-day range in UTC; avoids MySQL CONVERT_TZ (tz tables may be absent).
    day_start = timezone.make_aware(
        datetime.combine(today, datetime.min.time()),
        timezone.get_current_timezone(),
    )
    approved_today = Reservation.objects.filter(
        status=Reservation.Status.APPROVED,
        reviewed_at__gte=day_start,
        reviewed_at__lt=day_start + timedelta(days=1),
    ).count()
    busy_now = sum(
        1 for lab in labs if lab['state'] in ('inuse', 'reserved', 'pending')
    )

    class_rows = ClassSchedule.objects.filter(
        day_of_week=weekday,
        room_id__in=open_lab_ids,
        start_time__lt=minutes_to_time_obj(BUSINESS_CLOSE),
        end_time__gt=minutes_to_time_obj(BUSINESS_OPEN),
    ).values_list('start_time', 'end_time')
    reservation_rows = Reservation.objects.filter(
        status=Reservation.Status.APPROVED,
        request_date=today,
        room_id__in=open_lab_ids,
        start_time__lt=minutes_to_time_obj(BUSINESS_CLOSE),
        end_time__gt=minutes_to_time_obj(BUSINESS_OPEN),
    ).values_list('start_time', 'end_time')

    used_hours = sum(
        _clamped_hours(time_to_minutes(start), time_to_minutes(end))
        for start, end in list(class_rows) + list(reservation_rows)
    )
    open_count = len(open_rooms)
    utilization_today = (
        round(used_hours / (12 * open_count) * 100) if open_count else 0
    )

    hour_counts = {}
    class_starts = ClassSchedule.objects.filter(
        day_of_week=weekday
    ).values_list('start_time', flat=True)
    reservation_starts = Reservation.objects.filter(
        status=Reservation.Status.APPROVED, request_date=today
    ).values_list('start_time', flat=True)
    for value in list(class_starts) + list(reservation_starts):
        hour = time_to_minutes(value) // 60
        hour_counts[hour] = hour_counts.get(hour, 0) + 1
    busiest_hours = [
        {'hour': hour, 'value': hour_counts.get(hour, 0)}
        for hour in range(7, 19)
    ]

    upcoming = (
        Reservation.objects.select_related('user', 'room')
        .filter(status=Reservation.Status.APPROVED, request_date__gte=today)
        .order_by('request_date', 'start_time')[:8]
    )

    return {
        'stats': {
            'pending': pending,
            'approvedToday': approved_today,
            'busyNow': busy_now,
            'openLabs': open_count,
            'utilizationToday': utilization_today,
        },
        'busiestHours': busiest_hours,
        'upcoming': [reservation_row(item) for item in upcoming],
        'labs': labs,
    }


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
        .values('start_time')
    )
    by_hour = {}
    for row in hour_counts:
        hour = time_to_minutes(row['start_time']) // 60
        by_hour[hour] = by_hour.get(hour, 0) + 1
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
        blocks = blocks_for(room, day)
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
