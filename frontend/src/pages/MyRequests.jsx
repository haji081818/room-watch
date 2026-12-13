import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import MyRequestRow from '../components/MyRequestRow.jsx'
import { Skeleton, SkeletonRows } from '../components/Skeleton.jsx'
import { api } from '../api.js'
import { cap, fmtDate, timeRange } from '../utils.js'

const STATUS_OPTIONS = [
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'declined', label: 'Declined' },
  { key: 'cancelled', label: 'Cancelled' },
]
const LIVE_STATUSES = ['pending', 'approved']
const newestFirst = (a, b) => b.id - a.id
const oldestFirst = (a, b) => a.id - b.id
// Sorts by the reserved date and start time, not by when the request was made
const bySchedule = (a, b) => (
  `${a.date} ${String(a.startTime).padStart(5, '0')}`.localeCompare(`${b.date} ${String(b.startTime).padStart(5, '0')}`)
)
const SORT_OPTIONS = [
  { key: 'newest', label: 'Newest request', compare: newestFirst },
  { key: 'oldest', label: 'Oldest request', compare: oldestFirst },
  { key: 'soonest', label: 'Soonest date', compare: (a, b) => bySchedule(a, b) || newestFirst(a, b) },
  { key: 'latest', label: 'Latest date', compare: (a, b) => bySchedule(b, a) || newestFirst(a, b) },
]

const PAGE_SIZE = 8
const TABS = [
  { key: 'active', label: 'Active requests' },
  { key: 'history', label: 'History' },
  { key: 'all', label: 'All requests' },
]

function pageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1)
  const wanted = new Set([1, total, current - 1, current, current + 1])
  if (current <= 3) [2, 3, 4, 5].forEach((number) => wanted.add(number))
  if (current >= total - 2) [total - 4, total - 3, total - 2, total - 1].forEach((number) => wanted.add(number))
  const sorted = [...wanted].filter((number) => number >= 1 && number <= total).sort((a, b) => a - b)
  return sorted.flatMap((number, index) => (
    index > 0 && number - sorted[index - 1] > 1 ? [`gap-${number}`, number] : [number]
  ))
}

function RequestPagination({ page, totalPages, onChange }) {
  if (totalPages <= 1) return null
  return (
    <nav className="request-pagination" aria-label="Request pages">
      <button className="request-page request-page-arrow" type="button" disabled={page === 1} onClick={() => onChange(page - 1)} aria-label="Previous page">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
      </button>
      {pageNumbers(page, totalPages).map((entry) => (
        typeof entry === 'string' ? (
          <span className="request-page-gap" key={entry} aria-hidden="true">…</span>
        ) : (
          <button
            className={`request-page request-page-number${entry === page ? ' active' : ''}`}
            type="button"
            key={entry}
            aria-current={entry === page ? 'page' : undefined}
            aria-label={`Page ${entry}`}
            onClick={() => onChange(entry)}
          >
            {entry}
          </button>
        )
      ))}
      <span className="request-page-status">Page {page} of {totalPages}</span>
      <button className="request-page request-page-arrow" type="button" disabled={page === totalPages} onClick={() => onChange(page + 1)} aria-label="Next page">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
      </button>
    </nav>
  )
}

function MyRequests({ onNavigate, initialStatus }) {
  const [items, setItems] = useState(null)
  const [tab, setTab] = useState(initialStatus === 'declined' ? 'history' : 'active')
  const [sort, setSort] = useState('newest')
  const [status, setStatus] = useState(initialStatus ?? 'all')
  const [page, setPage] = useState(1)
  const [searchText, setSearchText] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [cancelError, setCancelError] = useState('')
  const [toast, setToast] = useState('')
  const [toastClosing, setToastClosing] = useState(false)
  const [dialog, setDialog] = useState(null)
  const [canceling, setCanceling] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [loading, setLoading] = useState(true)
  const dialogRef = useRef(null)
  const loadGeneration = useRef(0)
  const mutating = useRef(false)
  const dialogType = dialog?.type ?? null
  const dialogRequestId = dialog?.request.id ?? null

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current
    try {
      const data = await api('/reservations/mine')
      if (loadGeneration.current !== generation) return
      const reservations = data.reservations || []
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
    } catch (err) {
      if (loadGeneration.current === generation) setError(err.message)
    } finally {
      if (loadGeneration.current === generation) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const initialLoad = setTimeout(load, 0)
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && !mutating.current) load()
    }, 30000)
    return () => {
      clearTimeout(initialLoad)
      clearInterval(timer)
      loadGeneration.current += 1
    }
  }, [load])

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

  const tabItems = useMemo(() => {
    if (!items) return []
    if (tab === 'active') return items.filter((request) => LIVE_STATUSES.includes(request.status))
    if (tab === 'history') return items.filter((request) => !LIVE_STATUSES.includes(request.status))
    return items
  }, [items, tab])

  const tabCounts = useMemo(() => {
    const list = items || []
    const active = list.filter((request) => LIVE_STATUSES.includes(request.status)).length
    return { active, history: list.length - active, all: list.length }
  }, [items])

  const counts = useMemo(() => tabItems.reduce((totals, request) => {
    totals[request.status] = (totals[request.status] || 0) + 1
    return totals
  }, {}), [tabItems])

  const filteredItems = useMemo(() => {
    const term = searchText.trim().toLowerCase()
    const matches = term
      ? tabItems.filter((request) => [
        request.roomName,
        request.purpose,
        request.status,
        request.date,
        fmtDate(request.date),
        timeRange(request.startTime, request.endTime),
      ].some((value) => String(value || '').toLowerCase().includes(term)))
      : tabItems

    const { compare } = SORT_OPTIONS.find((option) => option.key === sort)
    return matches
      .filter((request) => status === 'all' || request.status === status)
      .sort(compare)
  }, [tabItems, searchText, sort, status])

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const pageStart = (currentPage - 1) * PAGE_SIZE
  const pageItems = filteredItems.slice(pageStart, pageStart + PAGE_SIZE)

  const selectTab = (key) => {
    const live = key === 'active'
    const history = key === 'history'
    const stillValid = status === 'all'
      || key === 'all'
      || (live && LIVE_STATUSES.includes(status))
      || (history && !LIVE_STATUSES.includes(status))
    setTab(key)
    if (!stillValid) setStatus('all')
    setPage(1)
  }

  const changeSort = (event) => {
    setSort(event.target.value)
    setPage(1)
  }

  const changeStatus = (event) => {
    setStatus(event.target.value)
    setPage(1)
  }

  const changeSearch = (event) => {
    setSearchText(event.target.value)
    setPage(1)
  }

  const goToPage = (next) => {
    setPage(next)
    requestAnimationFrame(() => {
      const title = document.getElementById('requests-list-title')
      title?.focus({ preventScroll: true })
      title?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start',
      })
    })
  }

  const refresh = async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }

  const isNarrowed = Boolean(searchText.trim()) || status !== 'all'

  const cancelRequest = async (request) => {
    mutating.current = true
    loadGeneration.current += 1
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
      mutating.current = false
      setCanceling(false)
    }
  }

  const deleteRequest = async (request) => {
    if (!['declined', 'cancelled'].includes(request.status)) {
      setDeleteError('Only declined or cancelled requests can be deleted.')
      return
    }
    mutating.current = true
    loadGeneration.current += 1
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
      mutating.current = false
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
        <header className="campus-page-banner">
          <h1>My reservations</h1>
          <p>Track your lab requests and view staff decisions.</p>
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
          <div className="request-list-section">
            <div className="request-tabs" aria-hidden="true">
              {TABS.map(({ key }) => <Skeleton key={key} className="skeleton-tab" />)}
            </div>
            <Skeleton className="skeleton-control" />
            <SkeletonRows label="Loading your requests…" count={4} />
          </div>
        ) : items !== null && (
          <>
            <section className="request-list-section" aria-labelledby="requests-list-title">
              <h2 id="requests-list-title" tabIndex={-1} className="staff-visually-hidden">Your reservation requests</h2>

              <div className="request-tabs" role="group" aria-label="Choose which requests to show">
                {TABS.map(({ key, label }) => (
                  <button
                    className={`request-tab${tab === key ? ' active' : ''}`}
                    type="button"
                    key={key}
                    aria-pressed={tab === key}
                    onClick={() => selectTab(key)}
                  >
                    {label} ({tabCounts[key]})
                  </button>
                ))}
              </div>

              <div className="request-toolbar">
                <form className="request-search" role="search" onSubmit={(event) => event.preventDefault()}>
                  <label htmlFor="request-search-input">Search requests</label>
                  <svg className="request-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-3.5-3.5" />
                  </svg>
                  <input
                    id="request-search-input"
                    type="search"
                    value={searchText}
                    onChange={changeSearch}
                    placeholder="Room or purpose"
                    autoComplete="off"
                  />
                </form>
                <button
                  className={`request-refresh${refreshing ? ' is-refreshing' : ''}`}
                  type="button"
                  onClick={refresh}
                  disabled={refreshing}
                  aria-label={refreshing ? 'Refreshing requests' : 'Refresh requests'}
                  title="Refresh requests"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 12a8 8 0 1 1-2.6-5.9" />
                    <path d="M20 4v5h-5" />
                  </svg>
                </button>
                <div className="request-filters">
                  <label className="request-field">
                    <span>Sort by</span>
                    <select value={sort} onChange={changeSort}>
                      {SORT_OPTIONS.map(({ key, label }) => (
                        <option key={key} value={key}>{label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="request-field">
                    <span>Status</span>
                    <select value={status} onChange={changeStatus}>
                      <option value="all">All statuses</option>
                      {STATUS_OPTIONS.map(({ key, label }) => (
                        <option key={key} value={key} disabled={!counts[key]}>{label} ({counts[key] || 0})</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              <div className="request-list-bar">
                <p className="request-range" aria-live="polite">
                  {filteredItems.length === 0
                    ? '0 requests'
                    : `Showing ${pageStart + 1}–${pageStart + pageItems.length} of ${filteredItems.length}${isNarrowed ? ` (filtered from ${tabItems.length})` : ''}`}
                </p>
                <RequestPagination page={currentPage} totalPages={totalPages} onChange={goToPage} />
              </div>

              {filteredItems.length > 0 ? (
                <div className="request-row-list">
                  {pageItems.map((request) => (
                    <MyRequestRow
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
                  <h3>
                    {searchText.trim()
                      ? `No requests match “${searchText.trim()}”.`
                      : isNarrowed
                        ? `You have no ${status} requests here.`
                        : tab === 'active'
                          ? 'You have no active requests.'
                          : 'Your history is empty.'}
                  </h3>
                  <button
                    className="link-btn"
                    type="button"
                    onClick={() => {
                      if (searchText.trim() || isNarrowed) {
                        setSearchText('')
                        setStatus('all')
                        setPage(1)
                      } else {
                        selectTab(tab === 'active' ? 'history' : 'active')
                      }
                    }}
                  >
                    {searchText.trim() || isNarrowed
                      ? 'Clear search and filters'
                      : tab === 'active' ? 'View history' : 'View active requests'}
                  </button>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* Rendered on body so it centres on the screen, not on the page section */}
      {dialog && activeRequest && createPortal(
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
        </div>,
        document.body,
      )}
    </section>
  )
}

export default MyRequests
