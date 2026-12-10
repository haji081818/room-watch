const BADGE = {
  free: 'badge-free',
  inuse: 'badge-busy',
  reserved: 'badge-reserved',
  maintenance: 'badge-maintenance',
}

const STATUS_LABEL = {
  free: 'Free',
  inuse: 'In use',
  reserved: 'Reserved',
  maintenance: 'Maintenance',
}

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

  return (
    <article className="card lab-card">
      <div className="lab-card-heading">
        <div className="lab-card-title">
          <h3>{lab.name}</h3>
          <p>{selectedDate}</p>
        </div>
        <span className={`badge ${BADGE[lab.state] || 'badge-rank'}`}>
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
            const description = `${status} from ${formatTime(segment.start)} to ${formatTime(segment.end)}`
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
          <span>7 AM</span>
          <span className="timeline-noon">12 PM</span>
          <span>7 PM</span>
        </div>
      </div>

      <p className="lab-card-note">{lab.note}</p>
    </article>
  )
}

export default LabCard
