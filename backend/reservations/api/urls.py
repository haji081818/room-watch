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
    path('bookings/<int:reserve_id>/approve', views.BookingApproveView.as_view(), name='booking-approve'),
    path('bookings/<int:reserve_id>/decline', views.BookingDeclineView.as_view(), name='booking-decline'),
    path('staff/overview', views.StaffOverviewView.as_view(), name='staff-overview'),
    path('staff/requests/pending', views.StaffPendingRequestsView.as_view(), name='staff-pending'),
    path('staff/accounts', views.StaffAccountsView.as_view(), name='staff-accounts'),
    path('staff/accounts/<int:user_id>/deactivate', views.StaffAccountDeactivateView.as_view(), name='staff-account-deactivate'),
    path('staff/reservations/<int:reserve_id>', views.StaffReservationDeleteView.as_view(), name='staff-reservation-delete'),
    path('staff/dashboard', views.StaffDashboardView.as_view(), name='staff-dashboard'),
    path('staff/summary', views.StaffSummaryView.as_view(), name='staff-summary'),
    path('schedules', views.SchedulesView.as_view(), name='schedules'),
    path('schedules/<int:schedule_id>', views.ScheduleDetailView.as_view(), name='schedule-detail'),
    path('rooms/<int:room_id>', views.RoomStatusView.as_view(), name='room-status'),
    path('rooms/<int:room_id>/maintenance', views.RoomMaintenanceView.as_view(), name='room-maintenance'),
    path('ai/insights', views.AiInsightsView.as_view(), name='ai-insights'),
]
