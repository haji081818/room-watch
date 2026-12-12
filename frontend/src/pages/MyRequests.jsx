import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import MyRequestCard from '../components/MyRequestCard.jsx'
import { api, getToken } from '../api.js'
import { cap, fmtDate, scrollToElement, timeRange } from '../utils.js'

const requestsByToken = new Map()

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'declined', label: 'Declined' },
  { key: 'cancelled', label: 'Cancelled' },
]

const SUMMARY = [
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'declined', label: 'Declined' },
]

function MyRequests({ onNavigate }) {
  const [items, setItems] = useState(() => requestsByToken.get(getToken()) ?? null)
  const [filter, setFilter] = useState('all')
  const [error, setError] = useState('')
  const [cancelError, setCancelError] = useState('')
  const [toast, setToast] = useState('')
  const [toastClosing, setToastClosing] = useState(false)
  const [dialog, setDialog] = useState(null)
  const [canceling, setCanceling] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [loading, setLoading] = useState(() => !requestsByToken.has(getToken()))
  const requestListRef = useRef(null)
  const dialogRef = useRef(null)
  const scrollCleanupRef = useRef(null)
  const dialogType = dialog?.type ?? null
  const dialogRequestId = dialog?.request.id ?? null

  const load = useCallback(async () => {
    try {
      const data = await api('/reservations/mine')
      const reservations = data.reservations || []
      requestsByToken.set(getToken(), reservations)
      setItems(reservations)
      setDialog((current) => {
        if (!current) return current
        const latestRequest = reservations.find((item) => item.id === current.request.id)
        if (!latestRequest) return null
        if (current.type === 'cancel' && !['pending', 'approved'].includes(latestRequest.status)) {
          return { type: 'details', request: latestRequest }
        }
        if (current.type === 'delete' && !['declined', 'cancelled'].includes(latestRequest.status)) {
          return { type: 'details', request: latestRequest }
        }
        return { ...current, request: latestRequest }
      })
      setError('')
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const initialLoad = setTimeout(load, 0)
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, 30000)
    return () => {
      clearTimeout(initialLoad)
      clearInterval(timer)
    }
  }, [load])

  useEffect(() => () => scrollCleanupRef.current?.(), [])

  useEffect(() => {
    if (!toast) return undefined
    const fadeTimer = setTimeout(() => setToastClosing(true), 3200)
    const removeTimer = setTimeout(() => setToast(''), 3500)
    return () => {
      clearTimeout(fadeTimer)
      clearTimeout(removeTimer)
    }
  }, [toast])

  useEffect(() => {
    if (!dialogType) return undefined
    const dialogElement = dialogRef.current
    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    const getFocusable = () => [...(dialogElement?.querySelectorAll(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? [])]
    const focusable = getFocusable()
    ;(focusable[0] ?? dialogElement)?.focus()

    const handleDialogKeydown = (event) => {
      if (event.key === 'Escape') {
        if (!canceling && !deleting) setDialog(null)
        return
      }
      if (event.key !== 'Tab' || !dialogElement) return

      const currentFocusable = getFocusable()
      const first = currentFocusable[0]
      const last = currentFocusable[currentFocusable.length - 1]
      if (!first || !last) {
        event.preventDefault()
        dialogElement.focus()
      } else if (!dialogElement.contains(document.activeElement)) {
        event.preventDefault()
        first.focus()
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', handleDialogKeydown)
    return () => {
      window.removeEventListener('keydown', handleDialogKeydown)
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [dialogType, dialogRequestId, canceling, deleting])

  const counts = useMemo(() => (items || []).reduce((totals, request) => {
    totals[request.status] = (totals[request.status] || 0) + 1
    return totals
  }, {}), [items])

  const filteredItems = useMemo(() => {
    if (!items) return []
    return filter === 'all' ? items : items.filter((request) => request.status === filter)
  }, [filter, items])

  const selectFilter = (key) => {
    const count = key === 'all' ? items.length : counts[key] || 0
    const hasMatches = count > 0
    const target = hasMatches ? requestListRef.current : document.documentElement
    scrollCleanupRef.current?.()
    scrollCleanupRef.current = scrollToElement(
      target,
      hasMatches ? 24 : 0,
      () => setFilter(key),
    )
  }

  const cancelRequest = async (request) => {
    setCanceling(true)
    setError('')
    setCancelError('')
    setToast('')
    setToastClosing(false)
    try {
      await api(`/reservations/${request.id}/cancel`, { method: 'PATCH' })
      setItems((current) => current.map((item) => item.id === request.id
        ? { ...item, status: 'cancelled' }
        : item))
      setDialog(null)
      setToastClosing(false)
      setToast('Your reservation request was cancelled.')
      await load()
    } catch (err) {
      setCancelError(err.message)
    } finally {
      setCanceling(false)
    }
  }

  const deleteRequest = async (request) => {
    if (!['declined', 'cancelled'].includes(request.status)) {
      setDeleteError('Only declined or cancelled requests can be deleted.')
      return
    }
    setDeleting(true)
    setDeleteError('')
    setToast('')
    setToastClosing(false)
    try {
      await api(`/reservations/${request.id}`, { method: 'DELETE' })
      setItems((current) => current.filter((item) => item.id !== request.id))
      setDialog(null)
      setToastClosing(false)
      setToast('Your reservation request was deleted.')
    } catch (err) {
      setDeleteError(err.message)
    } finally {
      setDeleting(false)
    }
  }

  const activeRequest = dialog
    ? items === null
      ? dialog.request
      : items.find((item) => item.id === dialog.request.id) ?? null
    : null
  const declineReason = activeRequest?.declineReason || activeRequest?.decisionReason || activeRequest?.rejectionReason

  return (
    <section className="my-requests-page">
      <div className="my-requests-content">
        <header className="page-head">
          <p className="eyebrow">RESERVATION TRACKING</p>
          <h1 className="page-title">My requests</h1>
          <p className="page-sub">Track your room reservation requests and check their approval status.</p>
        </header>

        {error && (
          <div className="alert requests-alert" role="alert">
            <span>{error}</span>
            {items === null && <button className="link-btn" type="button" onClick={() => { setLoading(true); load() }}>Try again</button>}
          </div>
        )}
        {toast && createPortal(
          <div className={`staff-toast staff-toast-success${toastClosing ? ' staff-toast-closing' : ''}`} role="status">
            {toast}
          </div>,
          document.body,
        )}

        {items === null && loading ? (
          <p className="requests-loading" role="status">Loading your requests...</p>
        ) : items !== null && (
          <>
            <section className="request-summary-grid" aria-label="Reservation summary">
              {SUMMARY.map(({ key, label }) => (
                <article className={`request-summary-card request-summary-${key}`} key={key}>
                  <span className="request-summary-label">{label}</span>
                  <strong>{counts[key] || 0}</strong>
                </article>
              ))}
            </section>

            <section ref={requestListRef} className="request-list-section" aria-labelledby="requests-list-title">
              <div className="request-list-heading">
                <div>
                  <h2 id="requests-list-title">Reservation history</h2>
                  <p>Review and manage your requests</p>
                </div>
                <span className="request-total">{items.length} {items.length === 1 ? 'request' : 'requests'}</span>
              </div>

              <div className="request-filter-list" role="group" aria-label="Filter reservations by status">
                {FILTERS.map(({ key, label }) => {
                  const number = key === 'all' ? items.length : counts[key] || 0
                  return (
                    <button
                      className={`request-filter${filter === key ? ' active' : ''}`}
                      type="button"
                      key={key}
                      aria-pressed={filter === key}
                      onClick={() => selectFilter(key)}
                    >
                      <span>{label}</span>
                      <span className="request-filter-count">{number}</span>
                    </button>
                  )
                })}
              </div>

              {filteredItems.length > 0 ? (
                <div className="request-card-list" aria-live="polite">
                  {filteredItems.map((request) => (
                    <MyRequestCard
                      key={request.id}
                      request={request}
                      onViewDetails={() => setDialog({ type: 'details', request })}
                      onViewReason={() => setDialog({ type: 'reason', request })}
                      onCancel={() => {
                        setCancelError('')
                        setDialog({ type: 'cancel', request })
                      }}
                      onDelete={() => {
                        setDeleteError('')
                        setDialog({ type: 'delete', request })
                      }}
                      onFindAnother={() => onNavigate?.('find')}
                    />
                  ))}
                </div>
              ) : items.length === 0 ? (
                <div className="card requests-empty-state">
                  <h3>You haven't submitted any reservation requests yet.</h3>
                  <p>Find an available room for your next class or activity.</p>
                  <button className="btn btn-primary" type="button" onClick={() => onNavigate?.('find')}>
                    Find an Available Room
                  </button>
                </div>
              ) : (
                <div className="card requests-empty-state requests-filter-empty" role="status">
                  <h3>No reservations found under this status.</h3>
                  <button className="link-btn" type="button" onClick={() => setFilter('all')}>
                    Show all requests
                  </button>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {dialog && activeRequest && (
        <div
          className={`request-dialog-backdrop${['delete', 'cancel'].includes(dialog.type) ? ' request-confirm-backdrop' : ''}`}
          onClick={() => !canceling && !deleting && setDialog(null)}
        >
          <section
            ref={dialogRef}
            className={`request-dialog${['delete', 'cancel'].includes(dialog.type) ? ' request-confirm-dialog' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="request-dialog-title"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
            {dialog.type === 'delete' ? (
              <>
                <span className="request-dialog-icon request-dialog-icon-danger" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v6m4-6v6" />
                  </svg>
                </span>
                <h2 id="request-dialog-title">Delete reservation request?</h2>
                <p>
                  This permanently removes this request from your history. You can’t undo this action.
                </p>
                <dl className="request-dialog-details request-confirm-details">
                  <div><dt>Room</dt><dd>{activeRequest.roomName}</dd></div>
                  <div>
                    <dt>Date and time</dt>
                    <dd>{fmtDate(activeRequest.date)} · {timeRange(activeRequest.startTime, activeRequest.endTime)}</dd>
                  </div>
                  <div><dt>Status</dt><dd className="request-confirm-status">{cap(activeRequest.status)}</dd></div>
                </dl>
                {deleteError && <p className="alert" role="alert">{deleteError}</p>}
                <div className="request-dialog-actions">
                  <button className="btn" type="button" disabled={deleting} onClick={() => setDialog(null)}>Keep request</button>
                  <button className="btn btn-danger" type="button" disabled={deleting} onClick={() => deleteRequest(activeRequest)}>
                    {deleting ? 'Deleting…' : 'Delete permanently'}
                  </button>
                </div>
              </>
            ) : dialog.type === 'cancel' ? (
              <>
                <span className="request-dialog-icon request-dialog-icon-danger" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="m9 9 6 6m0-6-6 6" />
                  </svg>
                </span>
                <h2 id="request-dialog-title">Cancel reservation request?</h2>
                <p>
                  This will mark the request as cancelled. You can submit a new request later if the room is still available.
                </p>
                <dl className="request-dialog-details request-confirm-details">
                  <div><dt>Room</dt><dd>{activeRequest.roomName}</dd></div>
                  <div>
                    <dt>Date and time</dt>
                    <dd>{fmtDate(activeRequest.date)} · {timeRange(activeRequest.startTime, activeRequest.endTime)}</dd>
                  </div>
                  <div><dt>Status</dt><dd className="request-confirm-status">{cap(activeRequest.status)}</dd></div>
                </dl>
                {cancelError && <p className="alert" role="alert">{cancelError}</p>}
                <div className="request-dialog-actions">
                  <button className="btn" type="button" disabled={canceling} onClick={() => setDialog(null)}>Keep request</button>
                  <button className="btn btn-danger" type="button" disabled={canceling} onClick={() => cancelRequest(activeRequest)}>
                    {canceling ? 'Cancelling…' : 'Cancel request'}
                  </button>
                </div>
              </>
            ) : dialog.type === 'reason' ? (
              <>
                <h2 id="request-dialog-title">Decline reason</h2>
                <p>{declineReason || 'No staff decline reason is available for this reservation.'}</p>
                <div className="request-dialog-actions">
                  <button className="btn btn-primary" type="button" onClick={() => setDialog(null)}>Close</button>
                </div>
              </>
            ) : (
              <>
                <h2 id="request-dialog-title">Reservation details</h2>
                <dl className="request-dialog-details">
                  <div><dt>Room</dt><dd>{activeRequest.roomName}</dd></div>
                  <div><dt>Status</dt><dd>{cap(activeRequest.status)}</dd></div>
                  <div><dt>Date</dt><dd>{fmtDate(activeRequest.date)}</dd></div>
                  <div><dt>Time</dt><dd>{timeRange(activeRequest.startTime, activeRequest.endTime)}</dd></div>
                  <div><dt>Students</dt><dd>{activeRequest.students}</dd></div>
                  <div><dt>Room type</dt><dd>{activeRequest.classType}</dd></div>
                  <div><dt>Purpose</dt><dd>{activeRequest.purpose || 'Purpose not provided.'}</dd></div>
                </dl>
                <div className="request-dialog-actions">
                  <button className="btn btn-primary" type="button" onClick={() => setDialog(null)}>Close</button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </section>
  )
}

export default MyRequests
