import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { timeRange } from '../utils.js'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const REFRESH_INTERVAL = 30000
const blank = { day: 1, startTime: '07:00', endTime: '09:00', subject: '', instructor: '' }

function Schedules() {
  const [rooms, setRooms] = useState([])
  const [roomsLoading, setRoomsLoading] = useState(true)
  const [roomId, setRoomId] = useState(null)
  const [items, setItems] = useState([])
  const [scheduleLoading, setScheduleLoading] = useState(true)
  const [form, setForm] = useState(blank)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [editingSnapshot, setEditingSnapshot] = useState(null)
  const [pendingRoomId, setPendingRoomId] = useState(null)
  const [pendingEditId, setPendingEditId] = useState(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [selectedDay, setSelectedDay] = useState(null)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [error, setError] = useState('')
  const [editorError, setEditorError] = useState('')
  const loadRequestRef = useRef(0)
  const editorRef = useRef(null)
  const subjectRef = useRef(null)
  const endTimeRef = useRef(null)
  const deleteTriggerRef = useRef(null)
  const deleteCancelRef = useRef(null)

  useEffect(() => {
    api('/rooms')
      .then((d) => {
        setRooms(d.rooms)
        setRoomId(d.rooms[0]?.id ?? null)
      })
      .catch((e) => setError(e.message))
      .finally(() => setRoomsLoading(false))
  }, [])

  const load = useCallback(async (background = false) => {
    const requestId = ++loadRequestRef.current
    if (!roomId) {
      setItems([])
      if (!background) setScheduleLoading(false)
      setRefreshing(false)
      return
    }

    if (background) setRefreshing(true)
    else setScheduleLoading(true)
    try {
      const data = await api(`/schedules?roomId=${roomId}`)
      if (requestId !== loadRequestRef.current) return
      setItems(data.schedules)
      setLastUpdated(new Date())
      setError('')
    } catch (err) {
      if (requestId === loadRequestRef.current) setError(err.message)
    } finally {
      if (requestId === loadRequestRef.current) {
        setScheduleLoading(false)
        setRefreshing(false)
      }
    }
  }, [roomId])
  useEffect(() => {
    const timer = setTimeout(() => { void load() }, 0)
    return () => {
      clearTimeout(timer)
      loadRequestRef.current += 1
    }
  }, [load])
  useEffect(() => {
    if (!roomId) return
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void load(true)
    }
    const timer = setInterval(refreshWhenVisible, REFRESH_INTERVAL)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [load, roomId])

  useEffect(() => {
    if (!formOpen) return
    const reducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches
    editorRef.current?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'center',
    })
    subjectRef.current?.focus({ preventScroll: true })
  }, [formOpen, editing])

  const room = rooms.find((r) => r.id === roomId)
  const baseline = editingSnapshot ?? blank
  const isDirty = Object.keys(blank).some(
    (key) => String(form[key] ?? '') !== String(baseline[key] ?? ''),
  )
  const daySections = DAYS.map((name, index) => {
    const day = index + 1
    return {
      day,
      name,
      classes: items.filter((item) => Number(item.day) === day),
    }
  })
  const dayFilters = [
    { day: null, name: 'All days', count: items.length },
    ...daySections.map(({ day, name, classes }) => ({
      day,
      name,
      count: classes.length,
    })),
  ]
  const visibleDays = daySections.filter(
    ({ day, classes }) =>
      selectedDay === null
        ? classes.length > 0
        : day === selectedDay && classes.length > 0,
  )
  const set = (key) => (e) => {
    setForm((current) => ({ ...current, [key]: e.target.value }))
    setEditorError('')
  }

  const resetEditor = () => {
    setEditing(null)
    setEditingSnapshot(null)
    setForm(blank)
    setFormOpen(false)
    setEditorError('')
    setPendingEditId(null)
    setPendingRoomId(null)
  }

  const changeRoom = (nextRoomId) => {
    loadRequestRef.current += 1
    setRoomId(nextRoomId)
    setItems([])
    setScheduleLoading(true)
    setConfirmDeleteId(null)
    setPendingRoomId(null)
    setPendingEditId(null)
    setSelectedDay(null)
    setError('')
    resetEditor()
  }

  const requestRoomChange = (nextRoomId) => {
    if (nextRoomId === roomId) {
      setPendingRoomId(null)
      return
    }
    if (isDirty) {
      setPendingRoomId(nextRoomId)
      return
    }
    changeRoom(nextRoomId)
  }

  const openAddForm = (day = selectedDay ?? blank.day) => {
    setError('')
    setEditorError('')
    setEditing(null)
    setEditingSnapshot(null)
    setForm({ ...blank, day })
    setFormOpen(true)
  }

  const save = async (e) => {
    e.preventDefault()
    if (form.endTime <= form.startTime) {
      setEditorError('End time must be after the start time.')
      endTimeRef.current?.focus()
      return
    }
    setEditorError('')
    setSaving(true)
    try {
      const body = { ...form, roomId, day: Number(form.day) }
      await api(editing ? `/schedules/${editing}` : '/schedules', { method: editing ? 'PUT' : 'POST', body })
      const savedDay = Number(form.day)
      resetEditor()
      if (selectedDay !== null) setSelectedDay(savedDay)
      await load()
    } catch (err) {
      setEditorError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const loadEditor = (s) => {
    const nextForm = { day: s.day, startTime: s.startTime.slice(0, 5), endTime: s.endTime.slice(0, 5), subject: s.subject, instructor: s.instructor }
    setError('')
    setEditorError('')
    setEditing(s.id)
    setEditingSnapshot(nextForm)
    setForm(nextForm)
    setFormOpen(true)
    setPendingEditId(null)
  }

  const edit = (s) => {
    if (formOpen && isDirty && editing !== s.id) {
      setPendingEditId(s.id)
      return
    }
    loadEditor(s)
  }

  const remove = async (id) => {
    setError('')
    setDeleting(true)
    try {
      await api(`/schedules/${id}`, { method: 'DELETE' })
      setConfirmDeleteId(null)
      if (editing === id) resetEditor()
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setDeleting(false)
    }
  }

  useEffect(() => {
    if (confirmDeleteId !== null) deleteCancelRef.current?.focus()
  }, [confirmDeleteId])

  const toggleMaintenance = async () => {
    const closed = room.status === 'active'
    const status = closed ? 'maintenance' : 'active'
    setError('')
    try {
      await api(`/rooms/${room.id}/maintenance`, {
        method: 'PUT',
        body: { closed },
      })
      setRooms((rs) => rs.map((r) => (r.id === room.id ? { ...r, status } : r)))
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="schedule-page">
      <header className="page-head schedule-page-head">
        <div>
          <h1 className="page-title">Class schedules</h1>
          <p className="page-sub">
            Manage weekly class times so students can find rooms that are truly
            available.
          </p>
        </div>
      </header>

      <section className="schedule-room-selector" aria-labelledby="schedule-room-title">
        <div className="schedule-room-heading">
          <h2 id="schedule-room-title">Choose a room</h2>
          <p>Select a room to view or update its recurring classes.</p>
        </div>
        {roomsLoading ? (
          <p className="schedule-loading" role="status">Loading rooms…</p>
        ) : rooms.length ? (
          <div className="room-tabs" role="group" aria-label="Rooms">
            {rooms.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`btn schedule-room-tab ${r.id === roomId ? 'btn-primary' : ''}`}
                disabled={saving || deleting || pendingEditId !== null}
                aria-pressed={r.id === roomId}
                onClick={() => requestRoomChange(r.id)}
              >
                {r.name}
                {r.status === 'maintenance' && (
                  <span className="schedule-room-tab-status">Maintenance</span>
                )}
              </button>
            ))}
          </div>
        ) : (
          <p className="schedule-empty-copy" role="status">
            No rooms are available to schedule.
          </p>
        )}
      </section>

      {pendingRoomId !== null && (
        <div className="schedule-switch-confirm" role="group" aria-label="Confirm room switch">
          <p>
            Discard your unsaved schedule changes and switch to{' '}
            <strong>{rooms.find((r) => r.id === pendingRoomId)?.name}</strong>?
          </p>
          <div>
            <button type="button" className="btn" onClick={() => setPendingRoomId(null)}>
              Keep editing
            </button>
            <button type="button" className="btn btn-danger" onClick={() => changeRoom(pendingRoomId)}>
              Discard and switch
            </button>
          </div>
        </div>
      )}

      {pendingEditId !== null && (
        <div className="schedule-switch-confirm" role="group" aria-label="Confirm changing the class being edited">
          <p>
            Discard your unsaved changes and edit{' '}
            <strong>{items.find((item) => item.id === pendingEditId)?.subject}</strong>?
          </p>
          <div>
            <button type="button" className="btn" onClick={() => setPendingEditId(null)}>
              Keep editing
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                const nextItem = items.find((item) => item.id === pendingEditId)
                if (nextItem) loadEditor(nextItem)
                else setPendingEditId(null)
              }}
            >
              Discard and edit
            </button>
          </div>
        </div>
      )}

      {error && <p className="alert" role="alert">{error}</p>}

      {room && (
        <>
          <section className="schedule-overview" aria-labelledby="schedule-title">
            <div>
              <h2 id="schedule-title">{room.name} weekly schedule</h2>
              <p>
                {scheduleLoading
                  ? 'Loading weekly schedule…'
                  : `${items.length} ${items.length === 1 ? 'class' : 'classes'} scheduled this week`}
              </p>
              {lastUpdated && !scheduleLoading && (
                <p className="schedule-overview-updated">
                  Updated {lastUpdated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · Auto-refreshes every 30 seconds
                </p>
              )}
            </div>
            <div className="schedule-overview-actions">
              <span className={`schedule-room-status schedule-room-status-${room.status}`}>
                {room.status === 'maintenance' ? 'Under maintenance' : 'Open'}
              </span>
              <button
                className="btn"
                type="button"
                disabled={scheduleLoading || refreshing || saving || deleting}
                onClick={() => void load(true)}
              >
                {refreshing ? 'Refreshing…' : 'Refresh schedule'}
              </button>
              <button
                className="btn"
                type="button"
                disabled={saving || deleting || confirmDeleteId !== null || pendingRoomId !== null || pendingEditId !== null}
                onClick={toggleMaintenance}
              >
                {room.status === 'active' ? 'Mark under maintenance' : 'Reopen room'}
              </button>
              {!formOpen && (
                <button
                  className="btn btn-primary"
                  type="button"
                  disabled={saving || deleting || confirmDeleteId !== null || pendingRoomId !== null || pendingEditId !== null}
                  onClick={() => openAddForm()}
                >
                  Add class
                </button>
              )}
            </div>
          </section>

          <section className="schedule-day-navigation" aria-labelledby="schedule-day-navigation-title">
            <div className="schedule-navigation-heading">
              <h3 id="schedule-day-navigation-title">Browse by day</h3>
              <span>{selectedDay === null ? 'Full week' : DAYS[selectedDay - 1]}</span>
            </div>
            <div className="schedule-day-filters" role="group" aria-label="Filter classes by day">
              {dayFilters.map(({ day, name, count }) => (
                <button
                  key={name}
                  type="button"
                  className={`schedule-day-filter${selectedDay === day ? ' active' : ''}`}
                  aria-pressed={selectedDay === day}
                  disabled={scheduleLoading || confirmDeleteId !== null}
                  onClick={() => setSelectedDay(day)}
                >
                  <span>{name}</span>
                  <span className="schedule-day-count">{count}</span>
                </button>
              ))}
            </div>
          </section>

          {formOpen && (
            <section
              id="schedule-editor"
              ref={editorRef}
              className="card schedule-editor"
              aria-labelledby="schedule-editor-title"
            >
              <div className="schedule-editor-heading">
                <div>
                  <h3 id="schedule-editor-title">{editing ? 'Edit class' : 'Add a class'}</h3>
                  <p>Class times repeat every week for this room.</p>
                </div>
              </div>
              {editorError && <p className="alert" role="alert">{editorError}</p>}
              <form className="schedule-form" onSubmit={save}>
                <label className="field">
                  Day of week
                  <select
                    value={form.day}
                    onChange={set('day')}
                    disabled={saving || deleting}
                  >
                    {DAYS.map((day, index) => (
                      <option key={day} value={index + 1}>{day}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Start time
                  <input
                    type="time"
                    min="07:00"
                    max="19:00"
                    value={form.startTime}
                    onChange={set('startTime')}
                    disabled={saving || deleting}
                    required
                  />
                </label>
                <label className="field">
                  End time
                  <input
                    ref={endTimeRef}
                    type="time"
                    min="07:00"
                    max="19:00"
                    value={form.endTime}
                    onChange={set('endTime')}
                    disabled={saving || deleting}
                    required
                  />
                </label>
                <label className="field">
                  Subject or class
                  <input
                    ref={subjectRef}
                    value={form.subject}
                    onChange={set('subject')}
                    disabled={saving || deleting}
                    required
                  />
                </label>
                <label className="field">
                  Instructor <span className="schedule-optional">(optional)</span>
                  <input
                    value={form.instructor}
                    onChange={set('instructor')}
                    disabled={saving || deleting}
                  />
                </label>
                <div className="schedule-form-actions">
                  <button
                    className="btn btn-primary"
                    type="submit"
                    disabled={saving || deleting}
                  >
                    {saving ? 'Saving…' : editing ? 'Save changes' : 'Add to schedule'}
                  </button>
                  <button
                    className="btn"
                    type="button"
                    disabled={saving || deleting}
                    onClick={resetEditor}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </section>
          )}

          {scheduleLoading ? (
            <p className="schedule-loading" role="status">Loading weekly schedule…</p>
          ) : visibleDays.length ? (
            <div className="schedule-days">
              {visibleDays.map(({ day, name, classes }) => (
                <section
                  key={day}
                  className="card schedule-day"
                  aria-labelledby={`schedule-day-${day}`}
                >
                  <div className="schedule-day-heading">
                    <h3 id={`schedule-day-${day}`}>{name}</h3>
                    <span>{classes.length} {classes.length === 1 ? 'class' : 'classes'}</span>
                  </div>
                  <ul className="schedule-class-list">
                    {classes.map((item) => (
                      <li
                        key={item.id}
                        className={`schedule-class-row${confirmDeleteId === item.id ? ' schedule-class-row-confirming' : ''}`}
                      >
                        <span className="schedule-class-time">
                          {timeRange(item.startTime, item.endTime)}
                        </span>
                        <div className="schedule-class-copy">
                          <h4>{item.subject}</h4>
                          {item.instructor && <p>Instructor: {item.instructor}</p>}
                        </div>
                        <div className="schedule-class-actions">
                          {confirmDeleteId === item.id ? (
                            <div
                              className="schedule-delete-confirm"
                              role="group"
                              aria-label={`Confirm deletion of ${item.subject}`}
                            >
                              <p>
                                Delete {item.subject} from {name}’s weekly schedule?
                                This cannot be undone.
                              </p>
                              <div>
                                <button
                                  ref={deleteCancelRef}
                                  className="btn"
                                  type="button"
                                  disabled={deleting}
                                  onClick={() => {
                                    setConfirmDeleteId(null)
                                    deleteTriggerRef.current?.focus()
                                  }}
                                >
                                  Keep class
                                </button>
                                <button
                                  className="btn btn-danger"
                                  type="button"
                                  disabled={deleting}
                                  onClick={() => remove(item.id)}
                                >
                                  {deleting ? 'Deleting…' : 'Delete class'}
                                </button>
                              </div>
                            </div>
                          ) : error ? null : (
                            <>
                              <button
                                className="btn"
                                type="button"
                                disabled={saving || deleting || confirmDeleteId !== null || pendingRoomId !== null || pendingEditId !== null}
                                aria-label={`Edit ${item.subject} on ${name}`}
                                onClick={() => edit(item)}
                              >
                                Edit
                              </button>
                              <button
                                className="btn"
                                type="button"
                                disabled={saving || deleting || confirmDeleteId !== null || pendingRoomId !== null || pendingEditId !== null}
                                aria-label={`Delete ${item.subject} on ${name}`}
                                onClick={(event) => {
                                  deleteTriggerRef.current = event.currentTarget
                                  setConfirmDeleteId(item.id)
                                }}
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ) : (
            <div className="card schedule-empty-state">
              <h3>
                {selectedDay === null
                  ? 'No classes scheduled yet'
                  : `Nothing scheduled on ${DAYS[selectedDay - 1]}`}
              </h3>
              <p>
                {selectedDay === null
                  ? 'Add recurring class times to keep this room’s availability accurate.'
                  : items.length
                    ? 'This room has classes on other days. You can view the full week or add a class for this day.'
                    : 'Add the weekly classes for this room so students know when it is in use.'}
              </p>
              <div className="schedule-empty-actions">
                {selectedDay !== null && items.length > 0 && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setSelectedDay(null)}
                  >
                    Show full week
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={saving || deleting}
                  onClick={() => openAddForm(selectedDay ?? blank.day)}
                >
                  {selectedDay === null ? 'Add first class' : `Add class on ${DAYS[selectedDay - 1]}`}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default Schedules
