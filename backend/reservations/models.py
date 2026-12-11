from django.conf import settings
from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import F, Q


class UserManager(BaseUserManager):
    """Manager for the custom User model. Email is the login field."""

    use_in_migrations = True

    def create_user(self, email, password=None, **extra_fields):
        if not email:
            raise ValueError('Users must have an email address.')
        email = self.normalize_email(email).lower()
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        extra_fields.setdefault('role', User.Role.STAFF)
        if extra_fields.get('is_staff') is not True:
            raise ValueError('Superuser must have is_staff=True.')
        if extra_fields.get('is_superuser') is not True:
            raise ValueError('Superuser must have is_superuser=True.')
        return self.create_user(email, password, **extra_fields)


class User(AbstractUser):
    """ERD: User. Replaces Django's built-in user (see AUTH_USER_MODEL in settings)."""

    class Role(models.TextChoices):
        STUDENT = "student", "Student"
        FACULTY = "faculty", "Faculty"
        STAFF = "staff", "Staff"

    objects = UserManager()

    user_id = models.AutoField(primary_key=True)
    full_name = models.CharField(max_length=100)
    email = models.EmailField(max_length=150, unique=True)
    role = models.CharField(max_length=10, choices=Role.choices)

    username = None
    first_name = None
    last_name = None

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['full_name', 'role']

    # Django's AbstractUser already provides password (stored hashed),
    # is_active, is_staff (admin-site access) and is_superuser.

    class Meta:
        db_table = "users"

    def save(self, *args, **kwargs):
        if self.email:
            self.email = self.email.strip().lower()
        super().save(*args, **kwargs)

    @property
    def is_staff_role(self):
        """True for the 'staff' role in the ERD (can approve/decline reservations)."""
        return self.role == self.Role.STAFF

    def __str__(self):
        return f"{self.full_name} ({self.role})"


class Room(models.Model):
    """ERD: Room."""

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        MAINTENANCE = "maintenance", "Maintenance"

    room_id = models.AutoField(primary_key=True)
    room_number = models.CharField(max_length=20, unique=True)
    seats = models.PositiveIntegerField()
    computers = models.PositiveIntegerField()
    capacity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.ACTIVE
    )

    class Meta:
        db_table = "rooms"

    def __str__(self):
        return f"Room {self.room_number}"


class ClassSchedule(models.Model):
    """ERD: Class Schedule. Weekly recurring, valid for one semester and school year."""

    class Semester(models.TextChoices):
        FIRST = "First Semester", "First Semester"
        SECOND = "Second Semester", "Second Semester"
        SUMMER = "Summer", "Summer"

    class Day(models.IntegerChoices):
        MONDAY = 1, "Monday"
        TUESDAY = 2, "Tuesday"
        WEDNESDAY = 3, "Wednesday"
        THURSDAY = 4, "Thursday"
        FRIDAY = 5, "Friday"
        SATURDAY = 6, "Saturday"
        SUNDAY = 7, "Sunday"

    schedule_id = models.AutoField(primary_key=True)
    # Each schedule belongs to exactly one room (Rule 3). Column name: room_id
    room = models.ForeignKey(
        Room, on_delete=models.CASCADE, related_name="class_schedules"
    )
    section = models.CharField(max_length=50)
    student_count = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    instructor = models.CharField(max_length=100, blank=True, default="")
    day_of_week = models.PositiveSmallIntegerField(choices=Day.choices)
    start_time = models.TimeField()
    end_time = models.TimeField()
    semester = models.CharField(max_length=20, choices=Semester.choices)
    school_year = models.CharField(max_length=9)  # e.g. "2026-2027"

    class Meta:
        db_table = "class_schedules"
        constraints = [
            models.CheckConstraint(
                condition=Q(end_time__gt=F("start_time")),
                name="class_schedule_end_after_start",
            ),
            models.CheckConstraint(
                condition=Q(day_of_week__gte=1, day_of_week__lte=7),
                name="class_schedule_valid_day",
            ),
        ]
        indexes = [
            models.Index(
                fields=["room", "school_year", "semester", "day_of_week"],
                name="idx_sched",
            )
        ]

    def __str__(self):
        return f"{self.section} - {self.get_day_of_week_display()} {self.start_time}-{self.end_time}"


class Reservation(models.Model):
    """ERD: Reservation."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        DECLINED = "declined", "Declined"
        CANCELLED = "cancelled", "Cancelled"

    reserve_id = models.AutoField(primary_key=True)
    # Submitted by exactly one user (Rules 1 and 2). Column name: user_id
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="reservations"
    )
    # Requests exactly one room (Rules 2 and 3). Column name: room_id
    room = models.ForeignKey(
        Room, on_delete=models.CASCADE, related_name="reservations"
    )
    request_date = models.DateField()  # the day the room is wanted
    start_time = models.TimeField()
    end_time = models.TimeField()
    student_count = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    purpose = models.CharField(max_length=120, blank=True, default='')
    status = models.CharField(
        max_length=10, choices=Status.choices, default=Status.PENDING
    )
    decline_reason = models.CharField(max_length=500, null=True, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='reviewed_reservations',
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "reservations"
        constraints = [
            models.CheckConstraint(
                condition=Q(end_time__gt=F("start_time")),
                name="reservation_end_after_start",
            ),
        ]
        indexes = [
            models.Index(
                fields=["room", "request_date", "status"], name="idx_res"
            )
        ]

    def __str__(self):
        return f"Reservation {self.reserve_id}: {self.room} on {self.request_date}"


class AuthToken(models.Model):
    """Opaque bearer token for the API. Only the SHA-256 hash is stored."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="auth_tokens"
    )
    key_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(db_index=True)

    class Meta:
        db_table = "auth_tokens"

    def __str__(self):
        return f"AuthToken for {self.user_id} (expires {self.expires_at})"
