from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from reservations.models import ClassSchedule, Reservation, Room, User

from .auth import issue_token
from .exceptions import ApiError
from .permissions import IsStaffRole
from .serializers import (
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
        return Response({
            'date': day.isoformat(),
            'rooms': [services.room_availability(room, day) for room in rooms],
        })


RECOMMENDATION_TIME_ERROR = (
    'Choose a valid date and time between 7:00 AM and 7:00 PM.'
)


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

        options = services.recommend(
            day, start, end, students, data['start'], data['end']
        )
        return Response({'rooms': options, 'source': 'rules'})


RESERVATION_INPUT_ERROR = 'Enter a valid reservation date and time.'
PAST_DATE_ERROR = 'Choose today or a future date.'


class ReservationCollectionView(APIView):
    """GET is staff-only; POST creates a reservation for the signed-in user."""

    def get_permissions(self):
        permissions = super().get_permissions()
        if self.request.method == 'GET':
            permissions.append(IsStaffRole())
        return permissions

    def get(self, request):
        status_filter = request.query_params.get('status', '')
        allowed = {'pending', 'approved', 'declined', 'cancelled'}
        reservations = Reservation.objects.select_related('user', 'room')
        if status_filter in allowed:
            reservations = reservations.filter(status=status_filter)
        reservations = reservations.order_by('request_date', 'start_time')
        return Response({
            'reservations': [
                services.reservation_row(item) for item in reservations
            ]
        })

    def post(self, request):
        serializer = ReservationCreateSerializer(data=request.data)
        day = start = end = students = None
        if serializer.is_valid():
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
                day = start = end = students = None
        if day is None or start is None or end is None or students is None:
            raise ApiError(status.HTTP_400_BAD_REQUEST, RESERVATION_INPUT_ERROR)
        if day < timezone.localdate():
            raise ApiError(status.HTTP_400_BAD_REQUEST, PAST_DATE_ERROR)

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
            blocks = services.blocks_for(room, day, include_pending=True)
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

        reservation = Reservation.objects.filter(reserve_id=reserve_id).first()
        if reservation is None or reservation.status != Reservation.Status.PENDING:
            raise ApiError(
                status.HTTP_404_NOT_FOUND, 'This request is no longer pending.'
            )

        if new_status == Reservation.Status.APPROVED:
            with transaction.atomic():
                Room.objects.select_for_update().get(room_id=reservation.room_id)
                blocks = services.blocks_for(
                    reservation.room,
                    reservation.request_date,
                    skip_id=reservation.reserve_id,
                    include_pending=False,
                )
                own_start = time_to_minutes(reservation.start_time)
                own_end = time_to_minutes(reservation.end_time)
                if has_overlap(blocks, own_start, own_end):
                    raise ApiError(
                        status.HTTP_409_CONFLICT,
                        'This request conflicts with another booking or class.',
                    )
                reservation.status = new_status
                reservation.save(update_fields=['status'])
        else:
            reservation.status = new_status
            reservation.save(update_fields=['status'])

        return Response({'ok': True, 'status': new_status})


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
