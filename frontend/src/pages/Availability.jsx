import { useEffect, useState } from 'react'
import { api } from '../api.js'
import LabCard from '../components/LabCard.jsx'
import { campusTime, time12, timeRange } from '../utils.js'

const OPEN = 7 * 60
const CLOSE = 19 * 60
const position = (minutes) => 100 * (minutes - OPEN) / (CLOSE - OPEN)
const STATUS = {
  free: 'Available',
  soon: 'Free soon',
  reserved: 'Reserved',
  inuse: 'In class',
  pending: 'Pending approval',
  maintenance: 'Maintenance',
  closed: 'Closed',
}

function segmentName(segment) {
  if (segment.state === 'reserved' && segment.purpose) {
    return segment.requesterName ? `${segment.purpose} · ${segment.requesterName}` : segment.purpose
  }
  return STATUS[segment.state]
}

function roomStatus(room, now) {
  if (room.state === 'maintenance') return { state: 'maintenance', details: room.note }
  if (now < OPEN || now >= CLOSE) {
    return { state: 'closed', details: 'Outside booking hours', when: '7:00 AM to 7:00 PM' }
  }
  const blocks = room.timeline.filter((block) => block.state !== 'free')
  const active = blocks.find(({ start, end }) => start <= now && now < end)
  const next = blocks.find(({ start }) => start > now)
  if (!active) {
    return {
      state: 'free',
      details: next ? `Next: ${segmentName(next)}` : 'No more bookings today',
      when: next ? `Free until ${time12(next.start)}` : 'Free for the rest of the day',
    }
  }

  let opens = active.end
  for (const block of blocks) {
    if (block.start <= opens) opens = Math.max(opens, block.end)
  }
  const soon = opens < CLOSE && opens - now <= 30
  return {
    state: soon && active.state !== 'pending' ? 'soon' : active.state,
    details: segmentName(active),
    when: opens === CLOSE ? 'No more openings today' : soon ? `Opens in ${opens - now} min` : `Opens at ${time12(opens)}`,
  }
}

function Availability({ revision, onReserve }) {
  const [snapshot, setSnapshot] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [building, setBuilding] = useState('')
  const [type, setType] = useState('')
  const [capacity, setCapacity] = useState('')
  const [status, setStatus] = useState('')

  useEffect(() => {
    let active = true
    let pending = false
    const load = async () => {
      if (pending) return
      pending = true
      try {
        const data = await api('/availability')
        if (active) {
          setSnapshot({ ...data, clock: campusTime() })
          setError('')
        }
      } catch (err) {
        if (active) setError(err.message)
      } finally {
        pending = false
      }
    }
    void load()
    const timer = setInterval(load, 30000)
    return () => { active = false; clearInterval(timer) }
  }, [retry, revision])

  const rooms = snapshot?.rooms ?? []
  const clock = snapshot?.clock
  const rows = rooms.map((room) => ({ room, ...roomStatus(room, clock.minutes) }))
  const buildings = [...new Set(rooms.map((room) => room.building).filter(Boolean))]
  const types = [...new Set(rooms.map((room) => room.type).filter(Boolean))]
  const shown = rows.filter(({ room, state }) => (
    (!buildings.includes(building) || room.building === building) && (!types.includes(type) || room.type === type)
    && room.seats >= Number(capacity) && (!status || state === status)
  ))

  return (
    <section aria-labelledby="board-title">
      <h2 id="board-title">Live campus board</h2>
      {error && (
        <div className="campus-actions campus-error" role="alert">
          <span>{error}{snapshot && ' Showing the last successful update.'}</span>
          <button type="button" onClick={() => setRetry((value) => value + 1)}>Try again</button>
        </div>
      )}
      {!snapshot && !error && <p role="status">Loading availability…</p>}
      {snapshot && (
        <>
          <div className="availability-context">
            <div className="availability-context-item">
              <span>Current date</span>
              <strong>{dateLabel}</strong>
            </div>
            <div className="availability-context-item availability-total">
              <span>Total laboratories</span>
              <strong>{rooms.length}</strong>
            </div>
            <p className="availability-refresh">Updates every 30 seconds</p>
          </div>

          <div
            className="availability-stat-grid"
            aria-label="Laboratory status summary"
            aria-live="polite"
          >
            {STATUS_CARDS.map(({ key, label, tone }) => (
              <article className="availability-stat-card" key={key}>
                <div className="availability-stat-label">
                  <span
                    className={`availability-status-dot ${tone}`}
                    aria-hidden="true"
                  />
                  <span>{label}</span>
                </div>
              </LabCard>
            ))}
            {!shown.length && <p className="campus-padding">{rooms.length ? 'No rooms match. Lower the capacity or clear a filter.' : 'No rooms are listed yet.'}</p>}
          </div>

          <section
            className="availability-labs"
            aria-labelledby="laboratories-heading"
          >
            <div className="availability-section-heading">
              <div>
                <h2 id="laboratories-heading">Laboratories</h2>
                <p>Daily schedules from 7:00 AM to 7:00 PM</p>
              </div>
              <span>
                {rooms.length}{" "}
                {rooms.length === 1 ? "laboratory" : "laboratories"}
              </span>
            </div>

            {rooms.length === 0 ? (
              <div className="card empty-state">
                <h3>No laboratory data available</h3>
                <p>Room schedules will appear here when they are available.</p>
              </div>
            ) : (
              <div className="lab-grid">
                {rooms.map((lab) => (
                  <LabCard key={lab.id} lab={lab} date={date} />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </section>
  )
}

export default Availability
