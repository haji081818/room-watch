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
          <div className="campus-fields campus-filters">
            {buildings.length > 0 && (
              <label>Building
                <select value={building} onChange={(event) => setBuilding(event.target.value)}>
                  <option value="">All buildings</option>
                  {buildings.map((name) => <option key={name}>{name}</option>)}
                </select>
              </label>
            )}
            {types.length > 0 && (
              <label>Room type
                <select value={type} onChange={(event) => setType(event.target.value)}>
                  <option value="">All types</option>
                  {types.map((name) => <option key={name}>{name}</option>)}
                </select>
              </label>
            )}
            <label>Minimum capacity<input type="number" min="0" placeholder="Any" value={capacity} onChange={(event) => setCapacity(event.target.value)} /></label>
            <label>Live status
              <select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">All statuses</option>
                {Object.entries(STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
          </div>
          <p className="campus-muted" role="status">
            {rows.filter((row) => row.state === 'free').length} of {rows.length} rooms available now. Showing {shown.length}.
          </p>
          <div className="campus-panel">
            {shown.map(({ room, state, details, when }) => (
              <LabCard key={room.id} room={room} onReserve={state === 'maintenance' ? undefined : () => onReserve(room)}>
                <div>
                  {details}
                  <div className="campus-timeline" role="group" aria-label={`${room.name} schedule, 7 AM to 7 PM`}>
                    {room.timeline.filter((block) => block.state !== 'free').map((block, index) => {
                      const description = `${segmentName(block)} · ${timeRange(block.start, block.end)}`
                      return (
                        <span
                          key={`${block.state}-${block.start}-${block.end}-${index}`}
                          className={`campus-timeline-block ${block.state}`}
                          style={{ left: `${position(block.start)}%`, width: `${position(block.end) - position(block.start)}%` }}
                          role="img"
                          tabIndex={0}
                          aria-label={description}
                          title={description}
                        />
                      )
                    })}
                    {clock.date === snapshot.date && clock.minutes >= OPEN && clock.minutes <= CLOSE && (
                      <span className="campus-timeline-now" style={{ left: `${position(clock.minutes)}%` }} title={`Current time ${time12(clock.minutes)}`} aria-hidden="true" />
                    )}
                  </div>
                </div>
                <div>
                  <span className={`campus-status status-${state}`}>{STATUS[state]}</span>
                  {when && <div className="campus-mono">{when}</div>}
                </div>
              </LabCard>
            ))}
            {!shown.length && <p className="campus-padding">{rooms.length ? 'No rooms match. Lower the capacity or clear a filter.' : 'No rooms are listed yet.'}</p>}
          </div>
          {rooms.length > 0 && <p><small>Bars show 7 AM–7 PM. Slate is class, amber is reserved, outlined amber is pending approval, and the maroon line is now.</small></p>}
        </>
      )}
    </section>
  )
}

export default Availability
