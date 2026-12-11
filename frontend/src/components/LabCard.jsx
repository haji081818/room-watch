const BADGE = {
  free: 'badge-free',
  inuse: 'badge-busy',
  reserved: 'badge-reserved',
  pending: 'badge-request-pending',
  maintenance: 'badge-maintenance',
}

const STATUS_LABEL = {
  free: 'Free',
  inuse: 'In use',
  reserved: 'Reserved',
  pending: 'Pending approval',
  maintenance: 'Maintenance',
}

const TIMELINE_HOURS = [
  '7 AM',
  '8 AM',
  '9 AM',
  '10 AM',
  '11 AM',
  '12 PM',
  '1 PM',
  '2 PM',
  '3 PM',
  '4 PM',
  '5 PM',
  '6 PM',
  '7 PM',
]

const formatTime = (minutes) => {
  const hour = Math.floor(minutes / 60)
  const minute = minutes % 60
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`
}

function LabCard({ lab, date }) {
  const selectedDate = new Date(`${date}T12:00:00`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
  const now = new Date()
  const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const currentMinutes = now.getHours() * 60 + now.getMinutes()
  const showCurrentTime = date === localDate && currentMinutes >= 420 && currentMinutes <= 1140
  const currentTimePosition = ((currentMinutes - 420) / 720) * 100
  const timelineLabel = `${lab.name} daily availability on ${selectedDate} from 7 AM to 7 PM`
  const bookings = lab.timeline.filter((segment) => segment.state === 'reserved')

  return (
    <article className="card lab-card">
      <div className="lab-card-heading">
        <div className="lab-card-title">
          <h3>{lab.name}</h3>
          <p>{selectedDate}</p>
        </div>
        <span className={`badge ${BADGE[lab.badgeState || lab.state] || 'badge-rank'}`}>
          {lab.badge}
        </span>
      </div>

      <div className="lab-card-metrics">
        <span><strong>{lab.seats}</strong> seats</span>
        <span><strong>{lab.computers}</strong> computers</span>
      </div>

      <div className="lab-timeline-block">
        <div className="lab-timeline-heading">
          <h4>Daily schedule</h4>
          <span>7 AM–7 PM</span>
        </div>
        <div className="timeline" role="group" aria-label={timelineLabel}>
          {lab.timeline.map((segment, index) => {
            const status = STATUS_LABEL[segment.state] || 'Scheduled'
            const bookingInfo = segment.state === 'reserved'
              ? ` Requested by ${segment.requesterName || 'a RoomWatch user'} for ${segment.purpose || 'a purpose not provided'}.`
              : ''
            const description = `${status} from ${formatTime(segment.start)} to ${formatTime(segment.end)}.${bookingInfo}`
            return (
              <span
                key={`${segment.start}-${segment.end}-${segment.state}-${index}`}
                className={`timeline-segment ${segment.state}`}
                style={{ flex: segment.end - segment.start }}
                role="img"
                tabIndex={0}
                aria-label={description}
                title={description}
              />
            )
          })}
          {showCurrentTime && (
            <span
              className="timeline-now"
              style={{ left: `${currentTimePosition}%` }}
              title={`Current time ${formatTime(currentMinutes)}`}
              aria-label={`Current time ${formatTime(currentMinutes)}`}
            />
          )}
        </div>
        <div className="timeline-axis" aria-hidden="true">
          {TIMELINE_HOURS.map((label, index) => (
            <span
              key={label}
              className={[
                index === 0 ? 'timeline-start' : '',
                index === TIMELINE_HOURS.length - 1 ? 'timeline-end' : '',
                index > 0 && index < TIMELINE_HOURS.length - 1
                  ? 'timeline-hour'
                  : '',
              ].filter(Boolean).join(' ')}
              style={{ left: `${(index / (TIMELINE_HOURS.length - 1)) * 100}%` }}
            >
              {label}
            </span>
          ))}
        </div>
      </div>

      {bookings.length > 0 && (
        <section className="lab-bookings" aria-label={`Approved bookings for ${lab.name}`}>
          <h4>Approved bookings</h4>
          <ul>
            {bookings.map((booking) => (
              <li key={`${booking.start}-${booking.end}-${booking.requesterName}`}>
                <div className="lab-booking-heading">
                  <strong>{booking.requesterName || 'RoomWatch user'}</strong>
                  <span>{formatTime(booking.start)}–{formatTime(booking.end)}</span>
                </div>
                <p>{booking.purpose || 'Purpose not provided'}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="lab-card-note">{lab.note}</p>
    </article>
  )
}

export default LabCard
