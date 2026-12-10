from rest_framework import serializers


class LoginSerializer(serializers.Serializer):
    email = serializers.CharField(max_length=150)
    password = serializers.CharField(max_length=128)


class RecommendationSerializer(serializers.Serializer):
    date = serializers.CharField(max_length=10)
    start = serializers.CharField(max_length=8)
    end = serializers.CharField(max_length=8)
    students = serializers.IntegerField(min_value=1, max_value=1000)


class ReservationCreateSerializer(serializers.Serializer):
    roomId = serializers.IntegerField(min_value=1)
    date = serializers.CharField(max_length=10)
    start = serializers.CharField(max_length=8)
    end = serializers.CharField(max_length=8)
    students = serializers.IntegerField(min_value=1, max_value=1000)


class DecisionSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=['approved', 'declined'])


class ScheduleWriteSerializer(serializers.Serializer):
    day = serializers.IntegerField(min_value=1, max_value=7)
    startTime = serializers.CharField(max_length=8)
    endTime = serializers.CharField(max_length=8)
    subject = serializers.CharField(max_length=50, allow_blank=False)
    instructor = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=''
    )


class RoomStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=['active', 'maintenance'])
