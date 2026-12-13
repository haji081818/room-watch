import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import CampusIcon from '../components/CampusIcon.jsx'
import ReservationDrawer from '../components/ReservationDrawer.jsx'
import { campusTime, fmtDate, nextCampusSlot, time12, timeRange } from '../utils.js'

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

function roomStatus(room, blocks, now) {
  if (room.state === 'maintenance') return { state: 'maintenance', details: room.note }
  if (now < OPEN || now >= CLOSE) {
    return { state: 'closed', details: 'Outside booking hours', when: '7 AM–7 PM' }
  }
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

function AvailabilityCard({ room, blocks, state, details, when, now, date, onReserve }) {
  const upcoming = room.nextUpcomingReservation
  return (
    <article className="campus-panel availability-card">
      <div className="availability-card-heading">
        <span className="availability-room-icon"><CampusIcon name="monitor" /></span>
        <div>
          <h2>{room.name}</h2>
          <p>{room.seats} seats · {room.computers} computers{room.building && ` · ${room.building}`}</p>
        </div>
        <span className={`campus-status status-${state}`}>{STATUS[state]}</span>
      </div>
      <div className="availability-card-status">
        {when && <strong>{when}</strong>}
        {details && <p>{details}</p>}
      </div>
      {state !== 'maintenance' && (
        <>
          <div className="availability-schedule">
            <div className="campus-timeline" aria-hidden="true">
              {blocks.map((block, index) => (
                <span
                  key={`${block.state}-${block.start}-${block.end}-${index}`}
                  className={`campus-timeline-block ${block.state}`}
                  style={{ left: `${position(block.start)}%`, width: `${position(block.end) - position(block.start)}%` }}
                />
              ))}
              {now !== null && now >= OPEN && now < CLOSE && (
                <span className="campus-timeline-now" style={{ left: `${position(now)}%` }} />
              )}
            </div>
            <div className="availability-hours" aria-hidden="true"><span>7 AM</span><span>1 PM</span><span>7 PM</span></div>
            <details>
              <summary>Today’s schedule</summary>
              {blocks.length ? (
                <ul>
                  {blocks.map((block, index) => (
                    <li key={`${block.start}-${block.end}-${index}`}>
                      <strong>{timeRange(block.start, block.end)}</strong>
                      <span>{segmentName(block)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p>No classes or reservations today.</p>}
            </details>
            {upcoming && upcoming.date > date && (
              <p className="availability-upcoming">
                {upcoming.status === 'pending' ? 'Upcoming request' : 'Upcoming reservation'}
                {' · '}{fmtDate(upcoming.date)} · {upcoming.start}–{upcoming.end}
              </p>
            )}
          </div>
          <button className="campus-primary availability-reserve" type="button" onClick={onReserve}>
            Reserve slot <CampusIcon name="arrow" />
          </button>
        </>
      )}
    </article>
  )
}

function Availability({ onNavigate }) {
  const [snapshot, setSnapshot] = useState(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const [building, setBuilding] = useState('')
  const [type, setType] = useState('')
  const [capacity, setCapacity] = useState('')
  const [status, setStatus] = useState('')
  const [reservation, setReservation] = useState(null)
  const [requestedRoom, setRequestedRoom] = useState(null)
  const confirmation = useRef(null)

  useEffect(() => {
    if (requestedRoom) confirmation.current?.focus()
  }, [requestedRoom])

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
        if (active) setRefreshing(false)
      }
    }
    void load()
    const timer = setInterval(load, 30000)
    return () => { active = false; clearInterval(timer) }
  }, [revision])

  const rooms = snapshot?.rooms ?? []
  const clock = snapshot?.clock
  const rows = rooms.map((room) => {
    const blocks = room.timeline.filter((block) => block.state !== 'free')
    return { room, blocks, ...roomStatus(room, blocks, clock.minutes) }
  })
  const buildings = [...new Set(rooms.map((room) => room.building).filter(Boolean))]
  const types = [...new Set(rooms.map((room) => room.type).filter(Boolean))]
  const shown = rows.filter(({ room, state }) => (
    (!buildings.includes(building) || room.building === building) && (!types.includes(type) || room.type === type)
    && Math.min(room.seats, room.computers) >= Number(capacity) && (!status || state === status)
  ))
  const available = rows.filter(({ state }) => state === 'free').length
  const refresh = () => {
    setRefreshing(true)
    setRevision((value) => value + 1)
  }

  return (
    <section className="lab-availability" aria-labelledby="availability-title">
      <header className="campus-page-banner">
        <h1 id="availability-title">Lab availability</h1>
        <p>See which labs are available now and what’s scheduled today.</p>
      </header>
      {error && (
        <div className="campus-actions campus-panel campus-padding campus-error" role="alert">
          <span>{error}{snapshot && ' Showing the last successful update.'}</span>
          <button type="button" onClick={refresh} disabled={refreshing}>Try again</button>
        </div>
      )}
      {!snapshot && !error && <p role="status">Loading availability…</p>}
      {requestedRoom && (
        <div ref={confirmation} className="campus-panel finder-confirmation campus-actions" role="status" tabIndex={-1}>
          <CampusIcon name="check" />
          <span>Request for <strong>{requestedRoom.name}</strong> sent. Pending staff review.</span>
          <button type="button" onClick={() => onNavigate('requests')}>Track request</button>
        </div>
      )}
      {snapshot && (
        <>
          <section className="campus-panel availability-toolbar" aria-labelledby="availability-filter-title">
            <div className="availability-toolbar-heading">
              <div>
                <h2 id="availability-filter-title">{available} of {rooms.length} labs available now</h2>
                <p>{fmtDate(snapshot.date)} · Updated {time12(clock.minutes)} PHT</p>
              </div>
              <button type="button" onClick={refresh} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</button>
            </div>
            <div className="campus-fields">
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
              <label>Group size<input type="number" min="0" placeholder="Any" value={capacity} onChange={(event) => setCapacity(event.target.value)} /></label>
              <label>Live status
                <select value={status} onChange={(event) => setStatus(event.target.value)}>
                  <option value="">All statuses</option>
                  {Object.entries(STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </div>
          </section>
          <p className="availability-count campus-muted" role="status">
            Showing {shown.length} of {rooms.length} labs · Updates every 30 seconds
          </p>
          {shown.length > 0 ? (
            <div className="availability-grid">
              {shown.map((row) => (
                <AvailabilityCard
                  key={row.room.id}
                  {...row}
                  date={snapshot.date}
                  now={clock.date === snapshot.date ? clock.minutes : null}
                  onReserve={() => {
                    setRequestedRoom(null)
                    setReservation({ room: row.room, slot: nextCampusSlot() })
                  }}
                />
              ))}
            </div>
          ) : (
            <p className="campus-panel campus-padding">
              {rooms.length ? 'No labs match these filters. Try another status or group size.' : 'No labs are listed yet.'}
            </p>
          )}
        </>
      )}
      {reservation && (
        <ReservationDrawer
          {...reservation}
          onClose={() => setReservation(null)}
          onReserve={(room) => { setRequestedRoom(room); refresh() }}
        />
      )}
    </section>
  )
}

export default Availability
