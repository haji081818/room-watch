import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'
import { timeRange } from '../utils.js'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const blank = { day: 1, startTime: '07:00', endTime: '09:00', subject: '', instructor: '' }

function Schedules() {
  const [rooms, setRooms] = useState([])
  const [roomId, setRoomId] = useState(null)
  const [items, setItems] = useState([])
  const [form, setForm] = useState(blank)
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api('/rooms').then((d) => { setRooms(d.rooms); setRoomId(d.rooms[0]?.id ?? null) }).catch((e) => setError(e.message))
  }, [])

  const load = useCallback(() => {
    if (roomId) api(`/schedules?roomId=${roomId}`).then((d) => setItems(d.schedules)).catch((e) => setError(e.message))
  }, [roomId])
  useEffect(() => { load() }, [load])

  const room = rooms.find((r) => r.id === roomId)
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })

  const save = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const body = { ...form, roomId, day: Number(form.day) }
      await api(editing ? `/schedules/${editing}` : '/schedules', { method: editing ? 'PUT' : 'POST', body })
      setForm(blank)
      setEditing(null)
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  const edit = (s) => {
    setEditing(s.id)
    setForm({ day: s.day, startTime: s.startTime.slice(0, 5), endTime: s.endTime.slice(0, 5), subject: s.subject, instructor: s.instructor })
  }

  const remove = async (id) => {
    setError('')
    try { await api(`/schedules/${id}`, { method: 'DELETE' }); load() } catch (err) { setError(err.message) }
  }

  const toggleMaintenance = async () => {
    const status = room.status === 'active' ? 'maintenance' : 'active'
    try {
      await api(`/rooms/${room.id}`, { method: 'PATCH', body: { status } })
      setRooms((rs) => rs.map((r) => (r.id === room.id ? { ...r, status } : r)))
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <>
      <header className="page-head">
        <h1 className="page-title">Class schedules</h1>
        <p className="page-sub">Add, edit or delete the weekly classes for each lab. Overlapping classes are blocked so availability stays accurate.</p>
      </header>

      <div className="room-tabs">
        {rooms.map((r) => (
          <button key={r.id} className={`btn ${r.id === roomId ? 'btn-primary' : ''}`} onClick={() => { setRoomId(r.id); setEditing(null); setForm(blank) }}>
            {r.name}{r.status === 'maintenance' ? ' (maintenance)' : ''}
          </button>
        ))}
      </div>

      <form className="card search" onSubmit={save}>
        <label className="field">Day
          <select value={form.day} onChange={set('day')}>{DAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select>
        </label>
        <label className="field">Start<input type="time" min="07:00" max="19:00" value={form.startTime} onChange={set('startTime')} required /></label>
        <label className="field">End<input type="time" min="07:00" max="19:00" value={form.endTime} onChange={set('endTime')} required /></label>
        <label className="field">Subject<input value={form.subject} onChange={set('subject')} required /></label>
        <label className="field">Instructor<input value={form.instructor} onChange={set('instructor')} /></label>
        <button className="btn btn-primary" type="submit">{editing ? 'Save' : 'Add class'}</button>
        {editing && <button className="btn" type="button" onClick={() => { setEditing(null); setForm(blank) }}>Cancel</button>}
      </form>

      {error && <p className="alert" role="alert">{error}</p>}

      <div className="card" style={{ marginTop: '1.1rem' }}>
        <div className="lab-head">
          <h2>{room?.name}</h2>
          {room && <button className="btn" onClick={toggleMaintenance}>{room.status === 'active' ? 'Mark under maintenance' : 'Reopen lab'}</button>}
        </div>
        {items.length === 0 && <p className="empty">No classes scheduled for this lab yet.</p>}
        {items.map((s) => (
          <div key={s.id} className="request-row">
            <div>
              <h3>{s.subject}</h3>
              <p>{DAYS[s.day - 1]} · {timeRange(s.startTime, s.endTime)}{s.instructor ? ` · ${s.instructor}` : ''}</p>
            </div>
            <div className="actions">
              <button className="btn" onClick={() => edit(s)}>Edit</button>
              <button className="btn" onClick={() => remove(s.id)}>Delete</button>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

export default Schedules
