from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.core.management.base import BaseCommand, CommandError

from reservations.models import ClassSchedule, Room, User


class Command(BaseCommand):
    help = 'Create the demo users, rooms and class schedules (local development only).'

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError('seed_demo only runs when DEBUG is True.')

        users_created = 0
        demos = [
            ('Charlie Shane Rivera', 'faculty1@roomwatch.test', 'faculty123', User.Role.FACULTY),
            ('Rica Leonor', 'student@roomwatch.test', 'student123', User.Role.STUDENT),
            ('Yeki Staff', 'staff@roomwatch.test', 'staff123', User.Role.STAFF),
        ]
        for name, email, password, role in demos:
            _, created = User.objects.get_or_create(
                email=email,
                defaults={
                    'full_name': name,
                    'role': role,
                    'password': make_password(password),
                },
            )
            users_created += created

        # Keep the faculty display name in sync (matches seedDatabase()).
        User.objects.filter(
            email='faculty1@roomwatch.test', role=User.Role.FACULTY
        ).update(full_name='Charlie Shane Rivera')

        rooms_created = 0
        room_data = [
            ('COMLAB 201', 40, 40),
            ('COMLAB 202', 35, 35),
            ('COMLAB 203', 30, 30),
            ('COMLAB 204', 45, 45),
        ]
        for name, seats, computers in room_data:
            _, created = Room.objects.get_or_create(
                room_number=name,
                defaults={'seats': seats, 'computers': computers, 'capacity': seats},
            )
            rooms_created += created

        # Rename legacy room labels if they exist (matches seedDatabase() in server.js).
        for legacy, current in [
            ('CL 1', 'COMLAB 201'),
            ('CL 2', 'COMLAB 202'),
            ('CL 3', 'COMLAB 203'),
            ('CL 4', 'COMLAB 204'),
        ]:
            Room.objects.filter(room_number=legacy).update(room_number=current)

        schedules_created = 0
        rooms = list(Room.objects.order_by('room_id'))
        if len(rooms) >= 3:
            samples = [
                (rooms[0], 'Programming 1', 1, '08:00', '10:00'),
                (rooms[1], 'Database Management', 2, '10:00', '12:00'),
                (rooms[2], 'Web Development', 3, '13:00', '15:00'),
            ]
            for room, subject, day, start, end in samples:
                _, created = ClassSchedule.objects.get_or_create(
                    room=room,
                    section=subject,
                    day_of_week=day,
                    start_time=start,
                    end_time=end,
                    defaults={
                        'student_count': 1,
                        'semester': settings.CURRENT_SEMESTER,
                        'school_year': settings.CURRENT_SCHOOL_YEAR,
                        'instructor': '',
                    },
                )
                schedules_created += created

        self.stdout.write(self.style.SUCCESS(
            'Demo data ready: '
            f'{users_created} new user(s), {rooms_created} new room(s), '
            f'{schedules_created} new class schedule(s).'
        ))
