import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import CampusIcon from '../components/CampusIcon.jsx'
import LabCard from '../components/LabCard.jsx'
import ReservationDrawer from '../components/ReservationDrawer.jsx'
import SlotFields from '../components/SlotFields.jsx'
import { fmtDate, nextCampusSlot, timeRange } from '../utils.js'

function FindLab({ onNavigate }) {
  const [defaults] = useState(nextCampusSlot)
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reservation, setReservation] = useState(null)
  const [requestedRoom, setRequestedRoom] = useState(null)
  const confirmation = useRef(null)

  useEffect(() => {
    if (requestedRoom) confirmation.current?.focus()
  }, [requestedRoom])

  const search = async (event) => {
    event.preventDefault()
    if (loading) return
    const values = Object.fromEntries(new FormData(event.currentTarget))
    const slot = { ...values, students: Number(values.students) }
    setError('')
    setResult(null)
    setRequestedRoom(null)
    if (slot.end <= slot.start) {
      setError('End time must be after the start time.')
      return
    }
    setLoading(true)
    try {
      const { rooms, source } = await api('/recommendations', { method: 'POST', body: slot })
      setResult({ rooms, source, slot })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <header className="finder-hero">
        <div className="campus-width finder-intro">
          <h1>Find a computer lab</h1>
          <p>Choose a date and time to find an available lab for your group.</p>
        </div>
      </header>
      <div className="campus-width finder-content">
        <section className="campus-panel finder-search" aria-labelledby="finder-title">
          <div className="finder-search-heading">
            <h2 id="finder-title">Search by schedule</h2>
            <p><CampusIcon name="clock" /> 7 AM–7 PM PHT</p>
          </div>
          <form className="campus-fields" onChange={() => { setResult(null); setError('') }} onSubmit={search}>
            <SlotFields defaults={defaults} disabled={loading} />
            <button className="campus-primary finder-submit" type="submit" disabled={loading} aria-busy={loading || undefined}>
              <CampusIcon name="search" />
              {loading ? 'Finding labs…' : 'Find labs'}
            </button>
          </form>
          {error && <p className="campus-error finder-error" role="alert">{error}</p>}
        </section>
        {requestedRoom && (
          <div ref={confirmation} className="campus-panel finder-confirmation campus-actions" role="status" tabIndex={-1}>
            <CampusIcon name="check" />
            <span>Request for <strong>{requestedRoom.name}</strong> sent. Pending staff review.</span>
            <button type="button" onClick={() => onNavigate('requests')}>Track request</button>
          </div>
        )}
        {result && (
          <section className="finder-results" aria-labelledby="finder-results-title">
            <h2 id="finder-results-title">Available labs</h2>
            <p className="campus-muted" role="status">
              {result.rooms.length} {result.rooms.length === 1 ? 'lab' : 'labs'} for {result.slot.students} people
              {' · '}{fmtDate(result.slot.date)} · {timeRange(result.slot.start, result.slot.end)}
            </p>
            {result.rooms.length > 0 ? (
              <div className="campus-panel">
                {result.rooms.map((room, index) => (
                  <LabCard key={room.id} room={room} onReserve={() => setReservation({ room, slot: result.slot })}>
                    <div>
                      {index === 0 && (
                        <span className="campus-status status-free">
                          {result.source === 'ai' ? 'Top AI recommendation' : 'Best capacity match'}
                        </span>
                      )}
                      {room.reason && <p className="finder-recommendation-reason">{room.reason}</p>}
                    </div>
                    <div>{room.score ?? Math.min(room.seats, room.computers) - result.slot.students} spare places</div>
                  </LabCard>
                ))}
              </div>
            ) : <p className="campus-panel campus-padding">Try another time or a smaller group.</p>}
          </section>
        )}
      </div>
      {reservation && (
        <ReservationDrawer
          {...reservation}
          onClose={() => setReservation(null)}
          onReserve={(room) => { setRequestedRoom(room); setResult(null) }}
        />
      )}
    </>
  )
}

export default FindLab
