from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin

from .models import ClassSchedule, Reservation, Room, User


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    ordering = ['email']
    list_display = ['email', 'full_name', 'role', 'is_active', 'is_staff', 'is_superuser']
    list_filter = ['role', 'is_active', 'is_staff']
    search_fields = ['email', 'full_name']
    fieldsets = (
        (None, {'fields': ('email', 'password')}),
        ('Personal info', {'fields': ('full_name', 'role')}),
        ('Permissions', {'fields': ('is_active', 'is_staff', 'is_superuser',
                                    'groups', 'user_permissions')}),
        ('Important dates', {'fields': ('last_login', 'date_joined')}),
    )
    add_fieldsets = (
        (None, {
            'classes': ('wide',),
            'fields': ('email', 'full_name', 'role', 'password1', 'password2'),
        }),
    )


@admin.register(Room)
class RoomAdmin(admin.ModelAdmin):
    list_display = ['room_number', 'seats', 'computers', 'capacity', 'status']
    list_filter = ['status']
    search_fields = ['room_number']


@admin.register(ClassSchedule)
class ClassScheduleAdmin(admin.ModelAdmin):
    list_display = ['section', 'room', 'instructor', 'day_of_week', 'start_time',
                    'end_time', 'semester', 'school_year']
    list_filter = ['semester', 'school_year', 'day_of_week', 'room']
    search_fields = ['section', 'instructor']


@admin.register(Reservation)
class ReservationAdmin(admin.ModelAdmin):
    list_display = ['reserve_id', 'user', 'room', 'request_date', 'start_time',
                    'end_time', 'student_count', 'status']
    list_filter = ['status', 'request_date', 'room']
    search_fields = ['user__email', 'user__full_name', 'room__room_number']
    date_hierarchy = 'request_date'
