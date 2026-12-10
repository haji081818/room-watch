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
]
