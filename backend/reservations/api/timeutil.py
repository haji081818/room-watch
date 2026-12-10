import re
from datetime import date, datetime, time

TIME_RE = re.compile(r'^(\d{1,2}):(\d{2})(?::(\d{2}))?$')
DATE_RE = re.compile(r'^\d{4}-\d{2}-\d{2}$')

BUSINESS_OPEN = 420    # 07:00
BUSINESS_CLOSE = 1140  # 19:00


def parse_time_to_minutes(value):
    """Parse 'HH:MM' or 'HH:MM:SS' strictly. Returns minutes since midnight or None."""
    if not isinstance(value, str):
        return None
    match = TIME_RE.match(value.strip())
    if not match:
        return None
    hour = int(match.group(1))
    minute = int(match.group(2))
    second = int(match.group(3) or 0)
    if hour > 23 or minute > 59 or second > 59:
        return None
    return hour * 60 + minute


def parse_date(value):
    """Parse a strict YYYY-MM-DD real calendar date. Returns date or None."""
    if not isinstance(value, str) or not DATE_RE.match(value.strip()):
        return None
    try:
        return datetime.strptime(value.strip(), '%Y-%m-%d').date()
    except ValueError:
        return None


def minutes_to_time(minutes):
    """Format minutes since midnight as 'HH:MM'."""
    return f'{minutes // 60:02d}:{minutes % 60:02d}'


def minutes_to_time_obj(minutes):
    return time(minutes // 60, minutes % 60)


def time_to_minutes(value):
    """Convert a datetime.time (or 'HH:MM[:SS]' string) to minutes."""
    if isinstance(value, str):
        return parse_time_to_minutes(value)
    return value.hour * 60 + value.minute


def readable_time(minutes):
    hour = minutes // 60
    minute = minutes % 60
    return f'{hour % 12 or 12}:{minute:02d} {"AM" if hour < 12 else "PM"}'


def overlaps(a_start, a_end, b_start, b_end):
    """Two ranges overlap when a.start < b.end and a.end > b.start."""
    return a_start < b_end and a_end > b_start


def has_overlap(blocks, start, end):
    return any(
        overlaps(block['start'], block['end'], start, end) for block in blocks
    )
