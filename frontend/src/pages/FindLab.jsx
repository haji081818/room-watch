import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { timeRange, todayISO } from '../utils.js'

function FindLab() {
  const [form, setForm] = useState({ date: todayISO(), start: '14:00', end: '16:00', students: 28 })
  const [result, setResult] = useState(null)
  const [searchId, setSearchId] = useState(0) // a new number replays the "appear" animation
  const [picked, setPicked] = useState(null) // id of the lab being requested (its card turns green)
  const [leaving, setLeaving] = useState(false) // true while every card fades out
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const timers = useRef([])

  const stopTimers = () => { timers.current.forEach(clearTimeout); timers.current = [] }
  useEffect(() => stopTimers, [])

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  // The API still expects a class type. Every lab is a computer lab, so it is sent quietly.
  const body = () => ({ ...form, classType: 'Computer Lab', students: Number(form.students) })

  const search = async (e) => {
    e.preventDefault()
    stopTimers()
    setLoading(true)
    setError('')
    try {
      const data = await api('/recommendations', { method: 'POST', body: body() })
      setPicked(null)
      setLeaving(false)
      setResult(data)
      setSearchId((n) => n + 1)
    } catch (err) {
      setError(err.message)
      setResult(null)
    } finally {
      setLoading(false)
    }
  }

  const request = async (lab) => {
    if (picked) return
    setError('')
    setPicked(lab.id) // only this card turns green
    try {
      await api('/reservations', { method: 'POST', body: { ...body(), roomId: lab.id } })
    } catch (err) {
      setPicked(null) // server refused: back to normal
      setError(err.message)
      return
    }
    timers.current.push(setTimeout(() => setLeaving(true), 1000)) // then everything fades
    timers.current.push(setTimeout(() => { setResult(null); setPicked(null); setLeaving(false) }, 1400))
  }

  const rooms = result?.rooms ?? []

  return (
    <>
      <h1 className="page-title">Find a free computer lab</h1>
      <p className="page-sub">Enter your class details. The database checks which labs are free. The AI ranks them and tells you why.</p>

      <form className="card search" onSubmit={search}>
        <label className="field">Date<input type="date" min={todayISO()} value={form.date} onChange={set('date')} required /></label>
        <label className="field">Start<input type="time" min="07:00" max="19:00" value={form.start} onChange={set('start')} required /></label>
        <label className="field">End<input type="time" min="07:00" max="19:00" value={form.end} onChange={set('end')} required /></label>
        <label className="field">Students<input type="number" min="1" value={form.students} onChange={set('students')} required /></label>
        <button className="btn btn-primary" type="submit" disabled={loading}>{loading ? 'Finding…' : 'Find labs'}</button>
      </form>

      {error && <p className="alert" role="alert">{error}</p>}

      {result && (
        <div key={searchId} className={`results${leaving ? ' leaving' : ''}`}>
          <div className="results-head appear" style={{ '--i': 0 }}>
            <h2>{rooms.length} {rooms.length === 1 ? 'lab is' : 'labs are'} free</h2>
            {rooms.length > 0 && (
              <span className="badge badge-free">{result.source === 'ai' ? 'AI ranked, database confirmed' : 'Ranked by fit, database confirmed'}</span>
            )}
          </div>
          {rooms.length === 0 && <p className="empty">No lab is free for {form.students} students at that time. Try another time or a smaller group.</p>}
          {rooms.map((lab, i) => {
            const isPicked = picked === lab.id
            return (
              <div key={lab.id} className={`card result appear${isPicked ? ' confirmed' : ''}`} style={{ '--i': i + 1 }}>
                <div>
                  <div className="result-title">
                    <span className={`badge ${isPicked || i === 0 ? 'badge-free' : 'badge-rank'}`}>
                      {isPicked ? 'Requested' : i === 0 ? 'Top pick' : `#${i + 1}`}
                    </span>
                    {lab.name}
                  </div>
                  <p className="meta">{lab.seats} seats · {lab.computers} computers · Free {timeRange(lab.freeFrom, lab.freeUntil)}</p>
                  <p className="reason">{lab.reason}</p>
                </div>
                {!isPicked && (
                  <button className={`btn ${i === 0 ? 'btn-primary' : ''}`} onClick={() => request(lab)} disabled={Boolean(picked)}>
                    Request this lab
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

export default FindLab
