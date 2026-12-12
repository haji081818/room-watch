# reservations/services.py: what each function does

All the rules live here as plain Python functions. A view only reads the request, calls one function,
and returns the result. A broken rule raises `RuleError`, whose message is safe to show the user and whose
`.status` is a suggested HTTP code. The frontend shows `data.error`.

```python
import json
from django.http import JsonResponse
from . import services

def recommendations(request):               # POST /api/recommendations
    data = json.loads(request.body)
    try:
        rooms = services.recommend_rooms(data["date"], data["start"], data["end"], data["students"])
    except services.RuleError as e:
        return JsonResponse({"error": str(e)}, status=e.status)
    return JsonResponse({"source": "rules", "rooms": rooms})
```

| Function | Takes | Returns | Used by (frontend page) |
|---|---|---|---|
| `authenticate_by_email(email, password)` | strings | the user, or `None` | Login |
| `recommend_rooms(day, start, end, students)` | date and times as `"2026-12-14"`, `"14:00"` | list of `{id, name, seats, computers, freeFrom, freeUntil, reason}`, best fit first | Find a lab. **The AI step starts from this list.** |
| `availability_board(now=None)` | nothing | list of `{id, name, seats, computers, state, badge, note, timeline}` | Availability |
| `create_reservation(user, room_id, day, start, end, students, class_type=None)` | | the new pending `Reservation` | Find a lab, "Request this lab" |
| `decide_reservation(reservation_id, status)` | `"approved"` or `"declined"` | the updated `Reservation` | Staff, Approve / Decline |
| `cancel_reservation(reservation_id, user)` | | the updated `Reservation` | My requests, Cancel |
| `validate_schedule(room_id, day_of_week, start, end, exclude_id=None, school_year=None, semester=None)` | | `(start, end)` as times, or raises `RuleError` | Schedules, before saving a class |
| `dashboard_stats(today=None)` | | `{pending, approvedThisWeek, utilization, busiestHours, upcoming}` (`upcoming` is a list of `Reservation`) | Staff |
| `plain_summary(stats)` | the dict above | one sentence | Staff, "usage summary" (the AI teammate can replace it) |

Also public if you need them: `is_room_free`, `find_free_rooms`, `busy_blocks`, `find_schedule_conflict`.

## The rules
- A lab is free when it is active, has enough seats, the time is inside 7:00 AM to 7:00 PM, and nothing overlaps it.
- Busy means a weekly class on that weekday, or an **approved** reservation on that date. Pending does not block.
- Back-to-back is allowed: a class ending at 10:00 does not block a booking starting at 10:00.
- Creating a request and approving it both check availability again. Approval locks the room row first.
- Staff cannot make requests.

## Settings it reads (all optional)
```python
TIME_ZONE = "Asia/Manila"          # otherwise "today" and "now" are wrong
CURRENT_SCHOOL_YEAR = "2026-2027"  # only classes of this school year count
CURRENT_SEMESTER = "1st"           # and this semester ("1st", "2nd", "Summer")
```

## Run the tests
```
python manage.py test reservations
```
