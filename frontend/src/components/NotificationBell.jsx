import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api.js'
import { SkeletonRows } from './Skeleton.jsx'
import { fmtDate, timeRange } from '../utils.js'

const POLL_INTERVAL = 30000
const MAX_ITEMS = 10

const storageKey = (user) => `roomwatch-read-notifications-${user.id ?? user.email}`

function loadSeen(user) {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey(user)) || '[]')
    return new Set(Array.isArray(stored) ? stored : [])
  } catch {
    return new Set()
  }
}

function saveSeen(user, seen) {
  try {
    localStorage.setItem(storageKey(user), JSON.stringify([...seen]))
  } catch {
    // Storage can be unavailable (private mode); notifications still work for this visit.
  }
}

function buildNotifications(user, reservations) {
  const byNewest = [...reservations].sort((a, b) => b.id - a.id)
  if (user.role === 'staff') {
    return byNewest
      .filter((request) => request.status === 'pending')
      .map((request) => ({
        key: `${request.id}:pending`,
        title: `New request for ${request.roomName}`,
        detail: `${request.userName} · ${fmtDate(request.date)} · ${timeRange(request.startTime, request.endTime)}`,
        target: 'reservations',
      }))
  }
  return byNewest
    .filter((request) => ['approved', 'declined'].includes(request.status))
    .map((request) => ({
      key: `${request.id}:${request.status}`,
      title: `${request.roomName} was ${request.status}`,
      detail: `${fmtDate(request.date)} · ${timeRange(request.startTime, request.endTime)}`,
      target: 'requests',
      request: { id: request.id, status: request.status },
    }))
}

function NotificationBell({ user, onNavigate }) {
  const [items, setItems] = useState([])
  const [seen, setSeen] = useState(() => loadSeen(user))
  const [open, setOpen] = useState(false)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const wrapperRef = useRef(null)
  const buttonRef = useRef(null)
  const request = useRef(null)

  const load = useCallback(async () => {
    if (request.current) return
    const path = user.role === 'staff' ? '/staff/requests/pending' : '/reservations/mine'
    const pending = api(path)
    request.current = pending
    try {
      const data = await pending
      if (request.current !== pending) return
      const next = buildNotifications(user, data.reservations || [])
      setItems(next)
      setError(false)
      // Forget read-marks for notifications that no longer exist.
      setSeen((current) => {
        const keys = new Set(next.map((item) => item.key))
        const kept = new Set([...current].filter((key) => keys.has(key)))
        return kept.size === current.size ? current : kept
      })
    } catch {
      if (request.current === pending) setError(true)
    } finally {
      if (request.current === pending) {
        request.current = null
        setLoading(false)
      }
    }
  }, [user])

  useEffect(() => {
    const first = setTimeout(load, 0)
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') load()
    }
    const timer = setInterval(refreshVisible, POLL_INTERVAL)
    document.addEventListener('visibilitychange', refreshVisible)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshVisible)
      request.current = null
    }
  }, [load])

  const unreadCount = useMemo(() => items.filter((item) => !seen.has(item.key)).length, [items, seen])

  useEffect(() => {
    saveSeen(user, seen)
  }, [user, seen])

  useEffect(() => {
    if (!open) return undefined
    const closeOnOutside = (event) => {
      if (!wrapperRef.current?.contains(event.target)) setOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', closeOnOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  const markRead = (keys) => {
    setSeen((current) => {
      const next = new Set(current)
      keys.forEach((key) => next.add(key))
      return next
    })
  }

  const toggle = () => {
    setOpen((current) => !current)
    if (!open) load()
  }

  const openItem = (item) => {
    markRead([item.key])
    setOpen(false)
    buttonRef.current?.focus()
    onNavigate?.(item.target, item.request)
  }

  const shown = items.slice(0, MAX_ITEMS)
  const label = unreadCount > 0
    ? `Notifications, ${unreadCount} unread`
    : 'Notifications, none unread'

  return (
    <div className="notif" ref={wrapperRef} onBlur={(event) => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }}>
      <button
        ref={buttonRef}
        type="button"
        className={`notif-bell${unreadCount > 0 ? ' has-unread' : ''}`}
        onClick={toggle}
        aria-label={label}
        aria-expanded={open}
        aria-controls="notification-panel"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" />
          <path d="M10 20a2 2 0 0 0 4 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="notif-count" aria-hidden="true">{unreadCount > 9 ? '9+' : unreadCount}</span>
        )}
      </button>
      <span className="staff-visually-hidden" role="status">
        {unreadCount > 0 && `${unreadCount} unread ${unreadCount === 1 ? 'notification' : 'notifications'}.`}
      </span>

      {open && (
        <section id="notification-panel" className="notif-panel" aria-label="Notifications">
          <div className="notif-panel-head">
            <h2>Notifications</h2>
            <button
              type="button"
              className="link-btn"
              disabled={unreadCount === 0}
              onClick={() => markRead(items.map((item) => item.key))}
            >
              Mark all as read
            </button>
          </div>
          {error && <p className="notif-empty" role="status">Couldn’t refresh notifications.</p>}
          {loading && <SkeletonRows label="Loading notifications…" count={2} />}
          {!loading && !error && shown.length === 0 && (
            <p className="notif-empty">
              {user.role === 'staff'
                ? 'No pending requests to review.'
                : 'No updates yet. You will be notified when staff approve or decline a request.'}
            </p>
          )}
          {shown.length > 0 && (
            <ul className="notif-list">
              {shown.map((item) => {
                const isUnread = !seen.has(item.key)
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      className={`notif-item${isUnread ? ' is-unread' : ''}`}
                      onClick={() => openItem(item)}
                    >
                      <span className="notif-dot" aria-hidden="true" />
                      <span className="notif-text">
                        <strong>{item.title}</strong>
                        <span>{item.detail}</span>
                      </span>
                      {isUnread && <span className="staff-visually-hidden">Unread</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

export default NotificationBell
