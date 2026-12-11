from rest_framework.permissions import BasePermission

STAFF_MESSAGE = 'Staff access is required.'


class IsStaffRole(BasePermission):
    """Allows only users whose database role is 'staff'."""

    message = STAFF_MESSAGE

    def has_permission(self, request, view):
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and getattr(user, 'role', None) == 'staff'
        )
