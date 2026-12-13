import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import StaffDeclineForm from '../components/StaffDeclineForm.jsx'
import { fmtDate, timeRange } from '../utils.js'

const FILTERS = ['all', 'pending', 'approved', 'declined', 'cancelled']

function StaffReservations() {
  const [reservations, setReservations] = useState([])
  const [clashes, setClashes] = useState(new Set())
  const [filter, setFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)
  const [toastClosing, setToastClosing] = useState(false)
  const [working, setWorking] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [decliningId, setDecliningId] = useState(null)
  const [declineReason, setDeclineReason] = useState('')
  const refreshInFlightRef = useRef(false)
  const refreshRequestedRef = useRef(false)
  const deleteTriggerRef = useRef(null)
  const deleteCancelRef = useRef(null)

  const refresh = useCallback(async () => {
    if (refreshInFlightRef.current) {
      refreshRequestedRef.current = true
      return
    }
    refreshInFlightRef.current = true
    setRefreshing(true)
    try {
      do {
        refreshRequestedRef.current = false
        try {
          const [all, pending] = await Promise.all([
            api('/reservations'),
            api('/staff/requests/pending'),
          ])
          setReservations(all.reservations)
          setHasLoaded(true)
          setLastUpdated(new Date())
          setClashes(new Set(
            pending.reservations
              .filter((reservation) => reservation.has_clash)
              .map((reservation) => reservation.id),
          ))
          setError('')
        } catch (err) {
          setError(err.message)
        }
      } while (refreshRequestedRef.current)
    } finally {
      setLoading(false)
      setRefreshing(false)
      refreshInFlightRef.current = false
    }
  }, [])

  useEffect(() => {
    const initialLoad = setTimeout(refresh, 0)
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, 30000)
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      clearTimeout(initialLoad)
      clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [refresh])

  useEffect(() => {
    if (!toast) return
    const fadeTimer = setTimeout(() => setToastClosing(true), 3200)
    const removeTimer = setTimeout(() => setToast(null), 3500)
    return () => {
      clearTimeout(fadeTimer)
      clearTimeout(removeTimer)
    }
  }, [toast])

  useEffect(() => {
    if (confirmDeleteId !== null) deleteCancelRef.current?.focus()
  }, [confirmDeleteId])

  const decide = async (id, decision, reason) => {
    setWorking(`${id}-${decision}`)
    setToast(null)
    setToastClosing(false)
    setError('')
    try {
      const options = { method: 'PUT' }
      if (decision === 'decline') options.body = { reason }
      await api(`/bookings/${id}/${decision}`, options)
      if (decision === 'decline') {
        setDecliningId(null)
        setDeclineReason('')
      }
      setToastClosing(false)
      setToast({
        kind: 'success',
        message: decision === 'approve' ? 'Request approved.' : 'Request declined.',
      })
      await refresh()
    } catch (err) {
      setToastClosing(false)
      setToast({ kind: 'error', message: err.message })
    } finally {
      setWorking('')
    }
  }

  const submitDecline = (event, id) => {
    event.preventDefault()
    const reason = declineReason.trim()
    if (reason) void decide(id, 'decline', reason)
  }

  const deleteReservation = async (id) => {
    const reservation = reservations.find((item) => item.id === id)
    if (!reservation || !['declined', 'cancelled'].includes(reservation.status)) {
      setToastClosing(false)
      setToast({ kind: 'error', message: 'Only declined or cancelled reservations can be deleted.' })
      setConfirmDeleteId(null)
      return
    }
    setWorking(`${id}-delete`)
    setToast(null)
    setToastClosing(false)
    setError('')
    try {
      await api(`/staff/reservations/${id}`, { method: 'DELETE' })
      setConfirmDeleteId(null)
      setToastClosing(false)
      setToast({ kind: 'success', message: 'Reservation deleted.' })
      await refresh()
    } catch (err) {
      setToastClosing(false)
      setToast({ kind: 'error', message: err.message })
    } finally {
      setWorking('')
    }
  }

  const cancelDelete = () => {
    setConfirmDeleteId(null)
    deleteTriggerRef.current?.focus()
  }

  const visibleReservations = reservations.filter(
    (reservation) => filter === 'all' || reservation.status === filter,
  )

  return (
    <section className="staff-dashboard staff-list-page">
      <header className="campus-page-banner">
        <h1>Reservation approvals</h1>
        <p>Review and track reservation requests across all laboratories.</p>
      </header>

      {toast && <div className={`staff-toast staff-toast-${toast.kind}${toastClosing ? ' staff-toast-closing' : ''}`} role="status">{toast.message}</div>}
      {error && (
        <div className="staff-error" role="alert">
          <span>
            {error}
            {hasLoaded && " Showing the last successful data; it may be out of date."}
          </span>
          <button
            type="button"
            className="staff-button staff-button-secondary"
            onClick={() => {
              if (!hasLoaded) setLoading(true);
              refresh();
            }}
          >
            Retry
          </button>
        </div>
      )}

      <section className="staff-card" aria-labelledby="reservations-heading">
        <div className="staff-card-heading staff-reservations-heading">
          <div>
            <h2 id="reservations-heading">All reservation requests</h2>
            <p>
              {hasLoaded ? `${reservations.length} total` : loading ? "Loading…" : "Unavailable"}
            </p>
            {lastUpdated && (
              <p className="staff-updated">
                Updated {lastUpdated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              </p>
            )}
          </div>
          <div className="staff-reservations-tools">
            <div className="staff-filter-list" role="group" aria-label="Filter reservations">
              {FILTERS.map((status) => (
                <button
                  type="button"
                  key={status}
                  className={`staff-button${filter === status ? ' staff-button-primary' : ' staff-button-secondary'}`}
                  aria-pressed={filter === status}
                  onClick={() => {
                    setConfirmDeleteId(null)
                    setFilter(status)
                  }}
                >
                  {status === 'all' ? 'All' : `${status[0].toUpperCase()}${status.slice(1)}`}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="staff-button staff-button-secondary"
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>

        {loading && !hasLoaded ? (
          <div className="staff-skeleton-list" aria-label="Loading reservations">
            <span className="staff-skeleton" />
            <span className="staff-skeleton" />
            <span className="staff-skeleton" />
          </div>
        ) : !hasLoaded ? (
          <p className="staff-empty" role="status">Reservations could not be loaded.</p>
        ) : visibleReservations.length ? (
          <div className="campus-table-scroll" role="region" aria-labelledby="reservations-heading" tabIndex={0}>
            <table className="campus-table campus-table-responsive" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">Room</th>
                  <th scope="col" role="columnheader">When</th>
                  <th scope="col" role="columnheader">Purpose</th>
                  <th scope="col" role="columnheader">Group</th>
                  <th scope="col" role="columnheader">Status</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {visibleReservations.map((reservation) => (
                  <tr key={reservation.id} role="row">
                    <td role="cell">{reservation.roomName}<br /><small>{reservation.userName}</small></td>
                    <td role="cell" className="campus-mono campus-table-time">
                      <span className="campus-table-label" aria-hidden="true">When</span>
                      {fmtDate(reservation.date)}<br />{timeRange(reservation.startTime, reservation.endTime)}
                    </td>
                    <td role="cell"><span className="campus-table-label" aria-hidden="true">Purpose</span>{reservation.purpose || 'Purpose not provided.'}</td>
                    <td role="cell" className="campus-mono"><span className="campus-table-label" aria-hidden="true">Group</span>{reservation.students}</td>
                    <td role="cell">
                      <span className={`staff-chip staff-chip-${reservation.status}`}>
                        {reservation.status[0].toUpperCase()}{reservation.status.slice(1)}
                      </span>
                      {reservation.status === 'pending' && clashes.has(reservation.id) && (
                        <> <span className="staff-chip staff-chip-clash">Schedule conflict</span></>
                      )}
                      <div className="campus-actions campus-table-actions">
                        {confirmDeleteId === reservation.id && ['declined', 'cancelled'].includes(reservation.status) ? (
                          <div className="staff-delete-confirm" role="group" aria-label="Confirm reservation deletion">
                            <p>
                              Permanently delete {reservation.roomName} for {reservation.userName}?
                              An approved booking will release its time slot.
                            </p>
                            <div className="staff-delete-confirm-actions">
                              <button
                                ref={deleteCancelRef}
                                type="button"
                                className="staff-button staff-button-secondary"
                                disabled={Boolean(working)}
                                onClick={cancelDelete}
                              >
                                Keep reservation
                              </button>
                              <button
                                type="button"
                                className="staff-button staff-button-danger"
                                disabled={Boolean(working)}
                                onClick={() => deleteReservation(reservation.id)}
                              >
                                {working === `${reservation.id}-delete` ? 'Deleting…' : 'Delete permanently'}
                              </button>
                            </div>
                          </div>
                        ) : decliningId === reservation.id ? (
                          <StaffDeclineForm
                            value={declineReason}
                            onChange={(event) => setDeclineReason(event.target.value)}
                            onCancel={() => {
                              setDecliningId(null)
                              setDeclineReason('')
                            }}
                            onSubmit={(event) => submitDecline(event, reservation.id)}
                            disabled={working === `${reservation.id}-decline`}
                          />
                        ) : (
                          <>
                            {reservation.status === 'pending' ? (
                              <>
                                <button
                                  type="button"
                                  className="staff-button staff-button-primary"
                                  disabled={Boolean(working) || clashes.has(reservation.id)}
                                  onClick={() => decide(reservation.id, 'approve')}
                                >
                                  {working === `${reservation.id}-approve` ? 'Approving…' : 'Approve'}
                                </button>
                                <button
                                  type="button"
                                  className="staff-button staff-button-secondary"
                                  disabled={Boolean(working)}
                                  onClick={() => {
                                    setDecliningId(reservation.id)
                                    setDeclineReason('')
                                  }}
                                >
                                  Decline
                                </button>
                              </>
                            ) : null}
                            {['declined', 'cancelled'].includes(reservation.status) && (
                              <button
                                type="button"
                                className="staff-button staff-button-danger"
                                disabled={Boolean(working)}
                                aria-label={`Delete reservation for ${reservation.userName}`}
                                onClick={(event) => {
                                  deleteTriggerRef.current = event.currentTarget
                                  setConfirmDeleteId(reservation.id)
                                }}
                              >
                                Delete
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="staff-empty" role="status">No reservations match this filter.</p>
        )}
      </section>
    </section>
  )
}

export default StaffReservations
