import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import MyRequestCard from '../components/MyRequestCard.jsx'
import { api } from '../api.js'
import { cap, fmtDate, scrollToElement, timeRange } from '../utils.js'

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
  const [items, setItems] = useState(null)
  const [filter, setFilter] = useState('all')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [dialog, setDialog] = useState(null)
  const [canceling, setCanceling] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [loading, setLoading] = useState(true)
  const requestListRef = useRef(null)
  const scrollCleanupRef = useRef(null)

  const load = useCallback(async () => {
    try {
      const data = await api('/reservations/mine')
      setItems(data.reservations || [])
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
    if (!dialog) return undefined
    const closeOnEscape = (event) => {
      if (event.key === 'Escape' && !canceling && !deleting) setDialog(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [dialog, canceling, deleting])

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
    setSuccess('')
    try {
      await api(`/reservations/${request.id}/cancel`, { method: 'PATCH' })
      setItems((current) => current.map((item) => item.id === request.id
        ? { ...item, status: 'cancelled' }
        : item))
      setDialog(null)
      setSuccess('Your reservation request was cancelled.')
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setCanceling(false)
    }
  }

  const deleteRequest = async (request) => {
    setDeleting(true)
    setDeleteError('')
    setSuccess('')
    try {
      await api(`/reservations/${request.id}`, { method: 'DELETE' })
      setItems((current) => current.filter((item) => item.id !== request.id))
      setDialog(null)
      setSuccess('Your reservation request was deleted.')
    } catch (err) {
      setDeleteError(err.message)
    } finally {
      setDeleting(false)
    }
  }

  const activeRequest = dialog?.request
  const declineReason = activeRequest?.declineReason || activeRequest?.decisionReason || activeRequest?.rejectionReason

  return (
    <section className="my-requests-page">
      <header className="page-head">
        <p className="eyebrow">RESERVATION TRACKING</p>
        <h1 className="page-title">My Requests</h1>
        <p className="page-sub">Track your laboratory reservation requests and check their approval status.</p>
      </header>

      {error && (
        <div className="alert requests-alert" role="alert">
          <span>{error}</span>
          {items === null && <button className="link-btn" type="button" onClick={() => { setLoading(true); load() }}>Try again</button>}
        </div>
      )}
      {success && <p className="notice requests-notice" role="status">{success}</p>}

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
                    onCancel={() => setDialog({ type: 'cancel', request })}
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
                  Find an Available Lab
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

      {dialog && activeRequest && (
        <div className="request-dialog-backdrop" onClick={() => !canceling && !deleting && setDialog(null)}>
          <section
            className="request-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="request-dialog-title"
            onClick={(event) => event.stopPropagation()}
          >
            {dialog.type === 'delete' ? (
              <>
                <span className="request-dialog-icon request-dialog-icon-danger" aria-hidden="true">!</span>
                <h2 id="request-dialog-title">Delete this request?</h2>
                <p>
                  This permanently removes the {activeRequest.status === 'cancelled' ? 'cancelled' : 'declined'} request
                  for <strong>{activeRequest.roomName}</strong> from your history.
                </p>
                {deleteError && <p className="alert" role="alert">{deleteError}</p>}
                <div className="request-dialog-actions">
                  <button className="btn" type="button" disabled={deleting} onClick={() => setDialog(null)}>Keep request</button>
                  <button className="btn btn-danger" type="button" disabled={deleting} onClick={() => deleteRequest(activeRequest)}>
                    {deleting ? 'Deleting...' : 'Delete request'}
                  </button>
                </div>
              </>
            ) : dialog.type === 'cancel' ? (
              <>
                <span className="request-dialog-icon request-dialog-icon-danger" aria-hidden="true">!</span>
                <h2 id="request-dialog-title">Cancel this request?</h2>
                <p>Cancel the reservation for <strong>{activeRequest.roomName}</strong> on {fmtDate(activeRequest.date)}?</p>
                <div className="request-dialog-actions">
                  <button className="btn" type="button" disabled={canceling} onClick={() => setDialog(null)}>Keep request</button>
                  <button className="btn btn-danger" type="button" disabled={canceling} onClick={() => cancelRequest(activeRequest)}>
                    {canceling ? 'Cancelling...' : 'Cancel request'}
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
