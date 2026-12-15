import json
import re
import time

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from reservations.models import (
    AuthToken,
    ClassSchedule,
    Reservation,
    Room,
    User,
)

from .auth import issue_token
from .exceptions import ApiError
from .permissions import IsStaffRole
from .serializers import (
    AccountCreateSerializer,
    DecisionSerializer,
    LoginSerializer,
    RecommendationSerializer,
    ReservationCreateSerializer,
    RoomStatusSerializer,
    ScheduleWriteSerializer,
)
from . import services
from .timeutil import (
    BUSINESS_CLOSE,
    BUSINESS_OPEN,
    has_overlap,
    minutes_to_time_obj,
    parse_date,
    parse_time_to_minutes,
    time_to_minutes,
)

# Used so the password check takes the same time whether or not the email exists.
DUMMY_PASSWORD_HASH = make_password('roomwatch-timing-equalizer')

LOGIN_FAILED = 'Email or password is incorrect.'

EMAIL_RE = re.compile(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')


def call_ai(messages, temperature=0.3, timeout=15):
    """Send a chat completion request using the Groq SDK."""
    if not settings.AI_API_KEY or not settings.AI_MODEL:
        raise RuntimeError('AI configuration is incomplete.')

    from groq import Groq

    client = Groq(
        api_key=settings.AI_API_KEY,
        timeout=timeout,
    )

    response = client.chat.completions.create(
        model=settings.AI_MODEL,
        messages=messages,
        temperature=temperature,
        max_tokens=500,
    )

    content = response.choices[0].message.content

    if not isinstance(content, str) or not content.strip():
        raise RuntimeError('AI returned an empty response.')

    return content.strip()


def capitalize_purpose(text):
    """Uppercase the first letter character, like JS .replace(/\\p{L}/u, ...)."""
    for index, char in enumerate(text):
        if char.isalpha():
            return text[:index] + char.upper() + text[index + 1:]
    return text


def start_time_has_passed(day, start):
    """True when `day` is today and `start` (minutes) is now or earlier."""
    if day != timezone.localdate():
        return False
    now = timezone.localtime().time()
    return start <= time_to_minutes(now)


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


class RoomsView(APIView):
    def get(self, request):
        rooms = Room.objects.order_by('room_number')
        return Response({'rooms': [services.room_payload(room) for room in rooms]})


class AvailabilityView(APIView):
    def get(self, request):
        raw_date = (request.query_params.get('date') or '').strip()
        day = parse_date(raw_date) if raw_date else timezone.localdate()
        if day is None:
            raise ApiError(status.HTTP_400_BAD_REQUEST, 'Choose a valid date.')
        if day < timezone.localdate():
            raise ApiError(
                status.HTTP_400_BAD_REQUEST, 'Choose today or a future date.'
            )
        rooms = Room.objects.order_by('room_number')
        upcoming = services.upcoming_reservations_by_room(day)
        return Response({
            'date': day.isoformat(),
            'rooms': [
                {
                    **services.room_availability(room, day),
                    'nextUpcomingReservation': upcoming.get(room.room_id),
                }
                for room in rooms
            ],
        })


RECOMMENDATION_TIME_ERROR = (
    'Choose a valid date and time between 7:00 AM and 7:00 PM.'
)


def ai_rank_rooms(options, students):
    """Rank only rooms already verified as available by Django.

    Returns (ranked_rooms, used_ai).
    """
    if not options:
        return options, False

    messages = [
        {
            'role': 'system',
            'content': (
                'You are RoomWatch, a campus laboratory room recommendation '
                'assistant. Rank only the supplied rooms. Consider how closely '
                'each room matches the requested group size using its seats '
                'and computers. Never invent room features or availability. '
                'Return valid JSON only, using this structure: '
                '{"recommendations":[{"id":1,"reason":"..."}]}. '
                'Include every supplied room exactly once.'
            ),
        },
        {
            'role': 'user',
            'content': json.dumps({
                'students': students,
                'available_rooms': [
                    {
                        'id': room['id'],
                        'name': room['name'],
                        'seats': room['seats'],
                        'computers': room['computers'],
                    }
                    for room in options
                ],
            }),
        },
    ]

    try:
        content = call_ai(messages, temperature=0.2)
        result = json.loads(content)
        if not isinstance(result, dict):
            return options, False

        recommendations = result.get('recommendations')
        if not isinstance(recommendations, list):
            return options, False

        original_ids = [room['id'] for room in options]
        returned_ids = [
            item['id']
            for item in recommendations
            if isinstance(item, dict) and 'id' in item
        ]

        if (
            len(returned_ids) != len(original_ids)
            or len(returned_ids) != len(recommendations)
            or set(returned_ids) != set(original_ids)
            or len(set(returned_ids)) != len(returned_ids)
        ):
            return options, False

        room_lookup = {room['id']: room for room in options}
        ranked = []

        for item in recommendations:
            room = room_lookup[item['id']].copy()
            reason = item.get('reason')

            if isinstance(reason, str) and reason.strip():
                room['reason'] = reason.strip()[:250]

            ranked.append(room)

        return ranked, True

    except Exception:
        return options, False


class RecommendationsView(APIView):
    def post(self, request):
        serializer = RecommendationSerializer(data=request.data)
        if not serializer.is_valid():
            raise ApiError(status.HTTP_400_BAD_REQUEST, RECOMMENDATION_TIME_ERROR)
        data = serializer.validated_data

        day = parse_date(data['date'])
        start = parse_time_to_minutes(data['start'])
        end = parse_time_to_minutes(data['end'])
        students = data['students']
        if (
            day is None
            or start is None
            or end is None
            or end <= start
            or start < BUSINESS_OPEN
            or end > BUSINESS_CLOSE
        ):
            raise ApiError(status.HTTP_400_BAD_REQUEST, RECOMMENDATION_TIME_ERROR)
        if day < timezone.localdate():
            raise ApiError(
                status.HTTP_400_BAD_REQUEST, 'Choose today or a future date.'
            )
        if start_time_has_passed(day, start):
            raise ApiError(status.HTTP_400_BAD_REQUEST, PAST_TIME_ERROR)

        options = services.recommend(
            day, start, end, students, data['start'], data['end']
        )

        if not options:
            return Response({'rooms': [], 'source': 'rules'})

        ranked_options, used_ai = ai_rank_rooms(options, students)

        return Response({
            'rooms': ranked_options,
            'source': 'ai' if used_ai else 'rules',
        })


RESERVATION_INPUT_ERROR = (
    'Enter a valid reservation date, time, and purpose of 1 to 120 characters.'
)
PAST_DATE_ERROR = 'Choose today or a future date.'
PAST_TIME_ERROR = (
    'This start time has already passed. Choose a future time.'
)


# Define the API view for retrieving and creating reservations.
class ReservationCollectionView(APIView):
    """GET is staff-only; POST creates a reservation for the signed-in user."""

    # Assign additional permissions depending on the HTTP request method.
    def get_permissions(self):
        permissions = super().get_permissions()

        # Restrict GET requests to staff members.
        if self.request.method == 'GET':
            permissions.append(IsStaffRole())

        return permissions

    # Retrieve reservation records from the database.
    def get(self, request):

        # Get the requested status filter from the URL query parameters.
        status_filter = request.query_params.get('status', '')

        # Define the accepted reservation statuses.
        allowed = {'pending', 'approved', 'declined', 'cancelled'}

        # Retrieve reservations together with their related user and room data.
        reservations = Reservation.objects.select_related('user', 'room')

        # Filter reservations if the provided status is valid.
        if status_filter in allowed:
            reservations = reservations.filter(status=status_filter)

        # Arrange reservations by requested date and starting time.
        reservations = reservations.order_by('request_date', 'start_time')

        # Return the reservation records as a JSON response.
        return Response({
            'reservations': [
                services.reservation_row(item) for item in reservations
            ]
        })

    def post(self, request):
        serializer = ReservationCreateSerializer(data=request.data)
        day = start = end = students = purpose = None
        if serializer.is_valid():
            data = serializer.validated_data
            purpose = capitalize_purpose(
                str(data.get('purpose') or '').strip()
            )
            day = parse_date(data['date'])
            start = parse_time_to_minutes(data['start'])
            end = parse_time_to_minutes(data['end'])
            students = data['students']
            if (
                day is None
                or start is None
                or end is None
                or end <= start
                or start < BUSINESS_OPEN
                or end > BUSINESS_CLOSE
                or not purpose
                or len(purpose) > 120
            ):
                day = start = end = students = purpose = None
        if (
            day is None
            or start is None
            or end is None
            or students is None
            or purpose is None
        ):
            raise ApiError(status.HTTP_400_BAD_REQUEST, RESERVATION_INPUT_ERROR)
        if day < timezone.localdate():
            raise ApiError(status.HTTP_400_BAD_REQUEST, PAST_DATE_ERROR)
        if start_time_has_passed(day, start):
            raise ApiError(status.HTTP_400_BAD_REQUEST, PAST_TIME_ERROR)

        with transaction.atomic():
            room = (
                Room.objects.select_for_update()
                .filter(room_id=serializer.validated_data['roomId'])
                .first()
            )
            if room is None or room.status != Room.Status.ACTIVE:
                raise ApiError(
                    status.HTTP_400_BAD_REQUEST,
                    'This lab is not available for requests.',
                )
            if students > room.seats or students > room.computers:
                raise ApiError(
                    status.HTTP_400_BAD_REQUEST,
                    'This lab does not have enough seats or computers.',
                )
            blocks = services.blocks_for(room, day)
            if has_overlap(blocks, start, end):
                raise ApiError(
                    status.HTTP_409_CONFLICT,
                    'This lab was just booked for part of that time. '
                    'Search again to see current availability.',
                )
            reservation = Reservation.objects.create(
                user=request.user,
                room=room,
                request_date=day,
                start_time=minutes_to_time_obj(start),
                end_time=minutes_to_time_obj(end),
                student_count=students,
                purpose=purpose,
                status=Reservation.Status.PENDING,
            )
        return Response(
            {'id': reservation.reserve_id, 'status': 'pending'},
            status=status.HTTP_201_CREATED,
        )


class MyReservationsView(APIView):
    def get(self, request):
        reservations = (
            Reservation.objects.select_related('user', 'room')
            .filter(user=request.user)
            .order_by('-request_date', 'start_time')
        )
        return Response({
            'reservations': [
                services.reservation_row(item) for item in reservations
            ]
        })


class ReservationCancelView(APIView):
    def patch(self, request, reserve_id):
        updated = Reservation.objects.filter(
            reserve_id=reserve_id,
            user=request.user,
            status__in=[
                Reservation.Status.PENDING,
                Reservation.Status.APPROVED,
            ],
        ).update(status=Reservation.Status.CANCELLED)
        if not updated:
            raise ApiError(
                status.HTTP_404_NOT_FOUND,
                'That request could not be cancelled.',
            )
        return Response({'ok': True})


class ReservationDeleteView(APIView):
    def delete(self, request, reserve_id):
        deleted, _ = Reservation.objects.filter(
            reserve_id=reserve_id,
            user=request.user,
            status__in=[
                Reservation.Status.DECLINED,
                Reservation.Status.CANCELLED,
            ],
        ).delete()
        if not deleted:
            raise ApiError(
                status.HTTP_404_NOT_FOUND,
                'Only declined or cancelled requests can be deleted.',
            )
        return Response({'ok': True})


class ReservationDecisionView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def patch(self, request, reserve_id):
        serializer = DecisionSerializer(data=request.data)
        if not serializer.is_valid():
            raise ApiError(
                status.HTTP_400_BAD_REQUEST, 'Choose approve or decline.'
            )
        new_status = serializer.validated_data['status']
        services.review_reservation(
            reserve_id,
            request.user,
            new_status,
            serializer.validated_data.get('reason', ''),
        )
        return Response({'ok': True, 'status': new_status})


class BookingApproveView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def put(self, request, reserve_id):
        services.review_reservation(
            reserve_id, request.user, Reservation.Status.APPROVED
        )
        return Response({'ok': True, 'status': 'approved'})


class BookingDeclineView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def put(self, request, reserve_id):
        reason = (
            request.data.get('reason', '')
            if isinstance(request.data, dict)
            else ''
        )
        services.review_reservation(
            reserve_id,
            request.user,
            Reservation.Status.DECLINED,
            reason if isinstance(reason, str) else '',
        )
        return Response({'ok': True, 'status': 'declined'})


class StaffOverviewView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def get(self, request):
        return Response(services.staff_overview())


class StaffPendingRequestsView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def get(self, request):
        return Response({'reservations': services.pending_requests()})


class StaffReservationDeleteView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def delete(self, request, reserve_id):
        if reserve_id < 1:
            raise ApiError(
                status.HTTP_400_BAD_REQUEST, 'Choose a valid reservation.'
            )
        deleted, _ = Reservation.objects.filter(
            reserve_id=reserve_id
        ).delete()
        if not deleted:
            raise ApiError(
                status.HTTP_404_NOT_FOUND,
                'That reservation could not be found.',
            )
        return Response({'ok': True})


class StaffAccountsView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def get(self, request):
        accounts = User.objects.order_by('full_name', 'email')
        return Response({
            'accounts': [
                {
                    'id': account.user_id,
                    'name': account.full_name,
                    'email': account.email,
                    'role': account.role,
                    'active': account.is_active,
                }
                for account in accounts
            ]
        })

    def post(self, request):
        serializer = AccountCreateSerializer(data=request.data)
        data = serializer.validated_data if serializer.is_valid() else {}
        name = str(data.get('name') or '').strip()
        email = str(data.get('email') or '').strip().lower()
        password = str(data.get('password') or '')
        role = str(data.get('role') or '')

        if not name or len(name) > 100:
            raise ApiError(
                status.HTTP_400_BAD_REQUEST,
                'Enter a name of up to 100 characters.',
            )
        if len(email) > 150 or not EMAIL_RE.match(email):
            raise ApiError(
                status.HTTP_400_BAD_REQUEST, 'Enter a valid email address.'
            )
        if len(password) < 8:
            raise ApiError(
                status.HTTP_400_BAD_REQUEST,
                'Use a password with at least 8 characters.',
            )
        if role not in (User.Role.STUDENT, User.Role.FACULTY, User.Role.STAFF):
            raise ApiError(
                status.HTTP_400_BAD_REQUEST,
                'Choose student, faculty, or staff.',
            )

        try:
            account = User.objects.create_user(
                email=email,
                password=password,
                full_name=name,
                role=role,
            )
        except IntegrityError:
            raise ApiError(
                status.HTTP_409_CONFLICT,
                'An account with that email already exists.',
            )
        return Response(
            {
                'account': {
                    'id': account.user_id,
                    'name': account.full_name,
                    'email': account.email,
                    'role': account.role,
                    'active': True,
                }
            },
            status=status.HTTP_201_CREATED,
        )


class StaffAccountDeactivateView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def put(self, request, user_id):
        if user_id < 1:
            raise ApiError(
                status.HTTP_400_BAD_REQUEST, 'Choose a valid account.'
            )
        if user_id == request.user.user_id:
            raise ApiError(
                status.HTTP_400_BAD_REQUEST,
                'You cannot deactivate your own account.',
            )
        updated = User.objects.filter(
            user_id=user_id, is_active=True
        ).update(is_active=False)
        if not updated and not User.objects.filter(user_id=user_id).exists():
            raise ApiError(
                status.HTTP_404_NOT_FOUND, 'Account was not found.'
            )
        AuthToken.objects.filter(user_id=user_id).delete()
        return Response({'ok': True, 'active': False})


class RoomMaintenanceView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def put(self, request, room_id):
        closed = (
            request.data.get('closed')
            if isinstance(request.data, dict)
            else None
        )
        if not isinstance(closed, bool):
            raise ApiError(
                status.HTTP_400_BAD_REQUEST,
                'Choose whether the lab is closed for maintenance.',
            )
        room = Room.objects.filter(room_id=room_id).first()
        if room is None:
            raise ApiError(status.HTTP_404_NOT_FOUND, 'Lab was not found.')
        room.status = (
            Room.Status.MAINTENANCE if closed else Room.Status.ACTIVE
        )
        room.save(update_fields=['status'])
        return Response({'ok': True})


_insight_cache = {'expires_at': 0.0, 'text': '', 'source': 'fallback'}


def _build_fallback_insight(overview):
    """Build a factual operational summary from live lab metrics when offline or unconfigured."""
    stats = overview['stats']
    busiest = overview['busiestHours']
    peak = max(busiest, key=lambda item: item['value'], default=None)

    open_labs = stats['openLabs']
    busy_now = stats['busyNow']
    utilization = stats['utilizationToday']
    pending = stats['pending']
    approved_today = stats['approvedToday']

    if open_labs == 0:
        return (
            'All computer laboratories are currently under maintenance. '
            f'{pending} reservation request(s) remain pending review.'
        )

    parts = [
        f'{busy_now} of {open_labs} open lab(s) are currently occupied '
        f'({utilization}% daily utilization).'
    ]
    if peak and peak['value'] > 0:
        hour = peak['hour']
        label = f'{hour % 12 or 12}:00 {"AM" if hour < 12 else "PM"}'
        parts.append(f'Peak activity starts around {label} ({peak["value"]} session(s)).')
    if pending > 0:
        parts.append(
            f'{pending} pending request(s) await staff review ({approved_today} approved today).'
        )
    else:
        parts.append(
            f'Approval queue is clear with 0 pending requests ({approved_today} approved today).'
        )
    return ' '.join(parts)


class AiInsightsView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def get(self, request):
        if _insight_cache['expires_at'] > time.time():
            return Response({
                'text': _insight_cache['text'],
                'source': _insight_cache['source'],
            })

        overview = services.staff_overview()
        metrics = {
            **overview['stats'],
            'busiestHours': overview['busiestHours'],
        }

        try:
            text = call_ai(
                [
                    {
                        'role': 'system',
                        'content': (
                            'Write one concise, factual operations insight from '
                            'the supplied aggregate lab metrics. Do not infer '
                            'causes or mention people.'
                        ),
                    },
                    {'role': 'user', 'content': json.dumps(metrics)},
                ],
                temperature=0.3,
                timeout=10,
            )
            _insight_cache['expires_at'] = time.time() + 300
            _insight_cache['text'] = text
            _insight_cache['source'] = 'ai'
            return Response({'text': text, 'source': 'ai'})
        except Exception:
            fallback_text = _build_fallback_insight(overview)
            _insight_cache['expires_at'] = time.time() + 60
            _insight_cache['text'] = fallback_text
            _insight_cache['source'] = 'fallback'
            return Response({'text': fallback_text, 'source': 'fallback'})


SCHEDULE_INPUT_ERROR = (
    'Enter a subject and a valid class time between 7:00 AM and 7:00 PM.'
)
SCHEDULE_CONFLICT_ERROR = (
    'That class overlaps an existing class or approved reservation.'
)


def _validated_schedule_input(request):
    """Shared validation for POST/PUT /api/schedules. Mirrors saveSchedule()
    in server.js: schedule fields first, then the lab choice."""
    serializer = ScheduleWriteSerializer(data=request.data)
    if not serializer.is_valid():
        raise ApiError(status.HTTP_400_BAD_REQUEST, SCHEDULE_INPUT_ERROR)
    data = serializer.validated_data

    start = parse_time_to_minutes(data['startTime'])
    end = parse_time_to_minutes(data['endTime'])
    if (
        start is None
        or end is None
        or end <= start
        or start < BUSINESS_OPEN
        or end > BUSINESS_CLOSE
    ):
        raise ApiError(status.HTTP_400_BAD_REQUEST, SCHEDULE_INPUT_ERROR)

    try:
        room_id = int(request.data.get('roomId'))
    except (TypeError, ValueError):
        room_id = 0
    room = Room.objects.filter(room_id=room_id).first() if room_id else None
    if room is None:
        raise ApiError(status.HTTP_400_BAD_REQUEST, 'Choose a lab first.')

    return room, data['day'], start, end, data['subject'].strip(), data.get(
        'instructor', ''
    ).strip()


class SchedulesView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def get(self, request):
        try:
            room_id = int(request.query_params.get('roomId'))
        except (TypeError, ValueError):
            room_id = 0
        if not room_id:
            raise ApiError(status.HTTP_400_BAD_REQUEST, 'Choose a lab first.')
        schedules = ClassSchedule.objects.filter(room_id=room_id).order_by(
            'day_of_week', 'start_time'
        )
        return Response({
            'schedules': [services.schedule_row(item) for item in schedules]
        })

    def post(self, request):
        room, day, start, end, subject, instructor = _validated_schedule_input(
            request
        )
        with transaction.atomic():
            Room.objects.select_for_update().get(room_id=room.room_id)
            if services.schedule_conflict(room, day, start, end):
                raise ApiError(
                    status.HTTP_409_CONFLICT, SCHEDULE_CONFLICT_ERROR
                )
            ClassSchedule.objects.create(
                room=room,
                section=subject,
                student_count=1,
                instructor=instructor,
                day_of_week=day,
                start_time=minutes_to_time_obj(start),
                end_time=minutes_to_time_obj(end),
                semester=settings.CURRENT_SEMESTER,
                school_year=settings.CURRENT_SCHOOL_YEAR,
            )
        return Response({'ok': True})


class ScheduleDetailView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def _get_schedule(self, schedule_id):
        schedule = ClassSchedule.objects.filter(schedule_id=schedule_id).first()
        if schedule is None:
            raise ApiError(
                status.HTTP_404_NOT_FOUND, 'Class schedule was not found.'
            )
        return schedule

    def put(self, request, schedule_id):
        schedule = self._get_schedule(schedule_id)
        room, day, start, end, subject, instructor = _validated_schedule_input(
            request
        )
        with transaction.atomic():
            Room.objects.select_for_update().get(room_id=room.room_id)
            if services.schedule_conflict(
                room, day, start, end, exclude_id=schedule.schedule_id
            ):
                raise ApiError(
                    status.HTTP_409_CONFLICT, SCHEDULE_CONFLICT_ERROR
                )
            schedule.room = room
            schedule.section = subject
            schedule.student_count = 1
            schedule.instructor = instructor
            schedule.day_of_week = day
            schedule.start_time = minutes_to_time_obj(start)
            schedule.end_time = minutes_to_time_obj(end)
            schedule.semester = settings.CURRENT_SEMESTER
            schedule.school_year = settings.CURRENT_SCHOOL_YEAR
            schedule.save()
        return Response({'ok': True})

    def delete(self, request, schedule_id):
        schedule = self._get_schedule(schedule_id)
        schedule.delete()
        return Response({'ok': True})


class RoomStatusView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def patch(self, request, room_id):
        serializer = RoomStatusSerializer(data=request.data)
        if not serializer.is_valid():
            raise ApiError(
                status.HTTP_400_BAD_REQUEST, 'Choose active or maintenance.'
            )
        room = Room.objects.filter(room_id=room_id).first()
        if room is None:
            raise ApiError(status.HTTP_404_NOT_FOUND, 'Lab was not found.')
        room.status = serializer.validated_data['status']
        room.save(update_fields=['status'])
        return Response({'ok': True})


class StaffDashboardView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def get(self, request):
        return Response(services.staff_dashboard())


class StaffSummaryView(APIView):
    permission_classes = [IsAuthenticated, IsStaffRole]

    def get(self, request):
        return Response(services.staff_summary())