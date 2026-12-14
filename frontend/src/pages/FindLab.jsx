import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import CampusIcon from '../components/CampusIcon.jsx'
import LabCard from '../components/LabCard.jsx'
import { FinderSkeleton } from '../components/Skeleton.jsx'
import ReservationDrawer from '../components/ReservationDrawer.jsx'
import SlotFields from '../components/SlotFields.jsx'
import { nextCampusSlot, timeRange } from '../utils.js'

const resultDate = new Intl.DateTimeFormat('en-US', {
  weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC',
})

function RecommendationInsight({ room, students }) {
  return (
    <section className="campus-panel finder-insight" aria-labelledby="finder-insight-title">
      <span className="finder-insight-icon"><CampusIcon name="chart" /></span>
      <div>
        <p className="finder-insight-label">Best match</p>
        <h3 id="finder-insight-title">{room.name}</h3>
        {room.reason && <p className="finder-insight-reason">{room.reason}</p>}
        <dl className="finder-insight-criteria">
          <div><dt>Seats</dt><dd>{room.seats}</dd></div>
          <div><dt>Computers</dt><dd>{room.computers}</dd></div>
          <div><dt>Group size</dt><dd>{students}</dd></div>
        </dl>
      </div>
    </section>
  )
}

function FindLab({ onNavigate }) {
  const [defaults] = useState(nextCampusSlot)
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reservation, setReservation] = useState(null)
  const [requestedRoom, setRequestedRoom] = useState(null)
  const confirmation = useRef(null)
  const resultsSection = useRef(null)
  const roomCount = result?.rooms.length ?? 0
  const bestRoom = result?.rooms[0]
  const aiRanked = result?.source === 'ai'

  useEffect(() => {
    if (requestedRoom) confirmation.current?.focus()
  }, [requestedRoom])

  useEffect(() => {
    if (!result || loading) return undefined
    const frame = window.requestAnimationFrame(() => {
      resultsSection.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [result, loading])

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
        <section className="campus-panel finder-search" aria-labelledby="finder-title" aria-describedby="finder-ranking-note">
          <div className="finder-search-heading">
            <h2 id="finder-title">AI room recommendations</h2>
            <p><CampusIcon name="clock" /> 7 AM–7 PM PHT</p>
          </div>
          <p id="finder-ranking-note" className="finder-ranking-note">
            RoomWatch checks availability before ranking labs. If AI is unavailable, labs are ranked by capacity.
          </p>
          <form className="campus-fields" onChange={() => { setResult(null); setError('') }} onSubmit={search}>
            <SlotFields defaults={defaults} disabled={loading} />
            <button className="campus-primary finder-submit" type="submit" disabled={loading} aria-busy={loading || undefined}>
              <CampusIcon name="search" />
              {loading ? 'Finding labs…' : 'Find labs'}
            </button>
          </form>
          {loading && <p className="finder-search-status" role="status">Checking room availability and ranking matches…</p>}
          {error && <p className="campus-error finder-error" role="alert">{error}</p>}
        </section>
        {loading && <FinderSkeleton />}
        {requestedRoom && (
          <div ref={confirmation} className="campus-panel finder-confirmation campus-actions" role="status" tabIndex={-1}>
            <CampusIcon name="check" />
            <span>Request for <strong>{requestedRoom.name}</strong> sent. Pending staff review.</span>
            <button type="button" onClick={() => onNavigate('requests')}>Track request</button>
          </div>
        )}
        {result && (
          <section ref={resultsSection} className="finder-results" aria-labelledby="finder-results-title">
            <div className="finder-results-heading">
              <div role="status">
                <h2 id="finder-results-title">
                  {roomCount === 1 ? '1 matching lab' : `${roomCount || 'No'} matching labs`}
                </h2>
                <p className="campus-muted">
                  {resultDate.format(new Date(`${result.slot.date}T00:00:00Z`))}
                  {' · '}{timeRange(result.slot.start, result.slot.end)}
                  {' · '}{result.slot.students} {result.slot.students === 1 ? 'person' : 'people'}
                </p>
              </div>
              {bestRoom && (
                <span className={`campus-status ${aiRanked ? 'status-free' : 'status-closed'}`}>
                  {aiRanked ? 'AI ranked' : 'Rule ranked'}
                </span>
              )}
            </div>
            {bestRoom && <RecommendationInsight room={bestRoom} students={result.slot.students} />}
            {result.rooms.length > 0 ? (
              <div className="campus-panel">
                {result.rooms.map((room, index) => (
                  <LabCard key={room.id} room={room} onReserve={() => setReservation({ room, slot: result.slot })}>
                    <div>
                      {index === 0 && (
                        <span className="campus-status status-free">
                          {aiRanked ? 'Top AI recommendation' : 'Best capacity match'}
                        </span>
                      )}
                      {index > 0 && room.reason && <p className="finder-recommendation-reason">{room.reason}</p>}
                    </div>
                    <div>{room.score ?? Math.min(room.seats, room.computers) - result.slot.students} spare seats</div>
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
