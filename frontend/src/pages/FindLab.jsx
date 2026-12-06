import { useState } from 'react'
import { api } from '../api.js'
import { timeRange, todayISO } from '../utils.js'

function FindLab() {
  const [form, setForm] = useState({ date: todayISO(), start: '14:00', end: '16:00', students: 28, classType: 'Computer Lab' })
  const [result, setResult] = useState(null)
  const [requested, setRequested] = useState({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const body = () => ({ ...form, students: Number(form.students) })

  const search = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      setResult(await api('/recommendations', { method: 'POST', body: body() }))
      setRequested({})
    } catch (err) {
      setError(err.message)
      setResult(null)
    } finally {
      setLoading(false)
    }
  }

  const request = async (lab) => {
    setError('')
    try {
      await api('/reservations', { method: 'POST', body: { ...body(), roomId: lab.id } })
      setRequested((r) => ({ ...r, [lab.id]: true }))
    } catch (err) {
      setError(err.message)
    }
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
        <label className="field">Class type
          <select value={form.classType} onChange={set('classType')}>
            <option>Computer Lab</option>
            <option>Lecture</option>
          </select>
        </label>
        <button className="btn btn-primary" type="submit" disabled={loading}>{loading ? 'Finding…' : 'Find labs'}</button>
      </form>

      {error && <p className="alert" role="alert">{error}</p>}

      {result && (
        <>
          <div className="results-head">
            <h2>{rooms.length} {rooms.length === 1 ? 'lab is' : 'labs are'} free</h2>
            {rooms.length > 0 && (
              <span className="badge badge-free">{result.source === 'ai' ? 'AI ranked, database confirmed' : 'Ranked by fit, database confirmed'}</span>
            )}
          </div>
          {rooms.length === 0 && <p className="empty">No lab is free for {form.students} students at that time. Try another time or a smaller group.</p>}
          {rooms.map((lab, i) => (
            <div key={lab.id} className={`card result ${i === 0 ? 'top' : ''}`}>
              <div>
                <div className="result-title">
                  <span className={`badge ${i === 0 ? 'badge-free' : 'badge-rank'}`}>{i === 0 ? 'Top pick' : `#${i + 1}`}</span>
                  {lab.name}
                </div>
                <p className="meta">{lab.seats} seats · {lab.computers} computers · Free {timeRange(lab.freeFrom, lab.freeUntil)}</p>
                <p className="reason">{lab.reason}</p>
              </div>
              <button className={`btn ${i === 0 ? 'btn-primary' : ''}`} onClick={() => request(lab)} disabled={requested[lab.id]}>
                {requested[lab.id] ? 'Requested' : 'Request this lab'}
              </button>
            </div>
          ))}
        </>
      )}
    </>
  )
}

export default FindLab
