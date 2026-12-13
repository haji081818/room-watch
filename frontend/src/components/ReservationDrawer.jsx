import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import CampusIcon from './CampusIcon.jsx'
import SlotFields from './SlotFields.jsx'

function ReservationDrawer({ room, slot, onClose, onReserve }) {
  const drawer = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const capacity = Math.min(room.seats, room.computers)

  useEffect(() => {
    const dialog = drawer.current
    if (!dialog.open) dialog.showModal()
  }, [])

  const reserve = async (event) => {
    event.preventDefault()
    if (busy) return
    const values = Object.fromEntries(new FormData(event.currentTarget))
    const purpose = values.purpose.trim()
    if (!purpose || values.end <= values.start) {
      setError(!purpose ? 'Enter a purpose for the reservation.' : 'End time must be after the start time.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await api('/reservations', {
        method: 'POST',
        body: { ...values, purpose, students: Number(values.students), roomId: room.id },
      })
      drawer.current?.close()
      onReserve(room)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={drawer}
      className="reservation-drawer"
      aria-labelledby="reservation-title"
      onClose={onClose}
      onCancel={(event) => { if (busy) event.preventDefault() }}
    >
      <form className="reservation-form" onSubmit={reserve}>
        <header className="reservation-header">
          <button className="reservation-close" type="button" aria-label="Close reservation" onClick={() => drawer.current.close()} disabled={busy}>
            <span aria-hidden="true">×</span>
          </button>
          <h2 id="reservation-title">Reserve {room.name}</h2>
          <p><CampusIcon name="monitor" /> {room.seats} seats · {room.computers} computers</p>
        </header>
        <div className="reservation-fields campus-form-stack">
          <label>
            Purpose
            <input name="purpose" placeholder="e.g. Programming practice" maxLength={120} disabled={busy} required />
          </label>
          <div className="reservation-slot campus-fields">
            <SlotFields defaults={slot} capacity={capacity} disabled={busy} />
          </div>
          {error && <p className="campus-error reservation-error" role="alert">{error}</p>}
        </div>
        <footer className="reservation-footer">
          <p>Staff review your request before the lab is booked.</p>
          <button type="button" onClick={() => drawer.current.close()} disabled={busy}>Cancel</button>
          <button className="campus-primary" type="submit" disabled={busy} aria-busy={busy || undefined}>{busy ? 'Sending…' : 'Send request'}</button>
        </footer>
      </form>
    </dialog>
  )
}

export default ReservationDrawer
