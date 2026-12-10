from django.urls import path

from . import views

urlpatterns = [
    path('auth/login', views.LoginView.as_view(), name='auth-login'),
    path('auth/me', views.MeView.as_view(), name='auth-me'),
    path('auth/logout', views.LogoutView.as_view(), name='auth-logout'),
    path('rooms', views.RoomsView.as_view(), name='rooms'),
    path('availability', views.AvailabilityView.as_view(), name='availability'),
    path('recommendations', views.RecommendationsView.as_view(), name='recommendations'),
    path('reservations', views.ReservationCollectionView.as_view(), name='reservations'),
    path('reservations/mine', views.MyReservationsView.as_view(), name='reservations-mine'),
    path('reservations/<int:reserve_id>/cancel', views.ReservationCancelView.as_view(), name='reservation-cancel'),
    path('reservations/<int:reserve_id>/decision', views.ReservationDecisionView.as_view(), name='reservation-decision'),
    path('reservations/<int:reserve_id>', views.ReservationDeleteView.as_view(), name='reservation-delete'),
    path('schedules', views.SchedulesView.as_view(), name='schedules'),
    path('schedules/<int:schedule_id>', views.ScheduleDetailView.as_view(), name='schedule-detail'),
    path('rooms/<int:room_id>', views.RoomStatusView.as_view(), name='room-status'),
    path('staff/dashboard', views.StaffDashboardView.as_view(), name='staff-dashboard'),
    path('staff/summary', views.StaffSummaryView.as_view(), name='staff-summary'),
]
