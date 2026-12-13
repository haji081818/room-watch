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
      const { rooms } = await api('/recommendations', { method: 'POST', body: slot })
      setResult({ rooms, slot })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="find-lab-page">
      <header className="page-head">
        <p className="eyebrow">COT Comlab - Room Reservation System</p>

        <h1 className="page-title">Find a room that fits.</h1>

        <p className="page-sub">
          Enter your preferred schedule and class size. RoomWatch checks room
          schedules and reservations to find available labs for your class.
        </p>
      </header>
      <div className="campus-width finder-content">
        <section className="campus-panel finder-search" aria-labelledby="finder-title">
          <div className="finder-search-heading">
            <h2 id="finder-title">Search by schedule</h2>
            <p><CampusIcon name="clock" /> Booking hours 7 AM–7 PM</p>
          </div>
        </div>
        <label className="field">
          Date
          <input
            type="date"
            min={todayISO()}
            value={form.date}
            onChange={set("date")}
            disabled={loading || Boolean(requesting)}
            required
          />
        </label>
        <label className="field">
          Start time
          <input
            type="time"
            min="07:00"
            max="19:00"
            value={form.start}
            onChange={set("start")}
            disabled={loading || Boolean(requesting)}
            required
          />
        </label>
        <label className="field">
          End time
          <input
            type="time"
            min="07:00"
            max="19:00"
            ref={endTimeRef}
            value={form.end}
            onChange={set("end")}
            disabled={loading || Boolean(requesting)}
            required
          />
        </label>
        <label className="field">
          Students
          <input
            type="number"
            min="1"
            max="1000"
            value={form.students}
            onChange={set("students")}
            disabled={loading || Boolean(requesting)}
            required
          />
        </label>
        <button
          className="btn btn-primary search-submit"
          type="submit"
          disabled={loading || Boolean(requesting)}
          aria-busy={loading || Boolean(requesting)}
        >
          <span>Show available rooms</span>
        </button>
      </form>

      {searchNeedsRefresh && (
        <p className="notice" role="status">
          Search details changed. Search again to refresh matching labs.
        </p>
      )}

      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}

      {confirmation && (
        <section
          ref={confirmationRef}
          className="request-confirmation"
          role="status"
          aria-labelledby="request-confirmation-title"
          tabIndex={-1}
        >
          <div className="confirmation-message">
            <span className="confirmation-mark" aria-hidden="true">
              ✓
            </span>
            <div className="confirmation-copy">
              <h2 id="request-confirmation-title">Request sent</h2>
              <p className="confirmation-summary">
                <strong>{requestedLab?.name}</strong>
                <span>
                  {selectedDate} ·{" "}
                  {timeRange(searchedForm.start, searchedForm.end)} ·{" "}
                  {searchedForm.students} students
                </span>
                <span>Purpose: {purpose.trim()}</span>
              </p>
              <span className="confirmation-status">Pending staff review</span>
            </div>
          </div>
          <div className="confirmation-actions">
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => onNavigate?.("requests")}
            >
              Track request
            </button>
          </form>
          {error && <p className="campus-error finder-error" role="alert">{error}</p>}
        </section>
      )}

      {result && (
        <div ref={resultsRef} className="results" aria-live="polite">
          <div className="results-head">
            <div>
              <p className="eyebrow">MATCHING COMPUTER LABS</p>
              <h2>
                {rooms.length} {rooms.length === 1 ? "room fits" : "rooms fit"}{" "}
                your search
              </h2>
              <p className="results-context">
                {selectedDate} ·{" "}
                {timeRange(searchedForm.start, searchedForm.end)} ·{" "}
                {searchedForm.students} people
              </p>
            </div>
            <span className="badge badge-rank">
              {result.source === "ai" ? "AI ranked" : "Rule ranked"}
            </span>
          </div>
          {rooms.length === 0 && (
            <div className="card empty-state">
              <h3>No rooms fit this search</h3>
              <p>
                Try a different time or a smaller group. Results only include
                rooms that fit everyone for the full time slot.
              </p>
            </div>
          )}
          {rooms.map((lab, index) => (
            <article
              key={lab.id}
              ref={requestLab?.id === lab.id ? requestCardRef : null}
              className="card result room-result"
            >
              <div className="room-result-content">
                <div className="result-title">
                  <span
                    className={`badge ${index === 0 ? "badge-free" : "badge-rank"}`}
                  >
                    {index === 0 ? "Best fit" : `Option ${index + 1}`}
                  </span>
                  {lab.name}
                </div>
                <p className="meta room-capacity">
                  {lab.seats} seats <span aria-hidden="true">·</span>{" "}
                  {lab.computers} computers <span aria-hidden="true">·</span>{" "}
                  Fits {searchedForm.students} people
                </p>
                <p className="reason">{lab.reason}</p>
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
