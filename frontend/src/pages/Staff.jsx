import { useEffect, useState } from 'react'
import RequestCard from '../components/RequestCard.jsx'
import { api } from '../api.js'

const hourLabel = (h) => String(h % 12 || 12)
const fetchAll = () => Promise.all([api('/staff/dashboard'), api('/reservations?status=pending')])

function Staff() {
  const [data, setData] = useState(null)
  const [pending, setPending] = useState([])
  const [summary, setSummary] = useState(null)
  const [error, setError] = useState('')

  const show = ([d, p]) => { setData(d); setPending(p.reservations) }

  useEffect(() => {
    let alive = true
    fetchAll().then((r) => { if (alive) show(r) }).catch((e) => { if (alive) setError(e.message) })
    api('/staff/summary').then((s) => { if (alive) setSummary(s) }).catch(() => { if (alive) setSummary({ text: 'The usage summary is unavailable right now.' }) })
    return () => { alive = false }
  }, [])

  const decide = async (id, status) => {
    setError('')
    try { await api(`/reservations/${id}/decision`, { method: 'PATCH', body: { status } }) } catch (e) { setError(e.message) }
    fetchAll().then(show).catch((e) => setError(e.message))
  }

  if (!data) return <p className="empty" style={{ marginTop: '4rem' }}>{error || 'Loading dashboard…'}</p>

  const max = Math.max(...data.busiestHours.map((h) => h.value), 1)

  return (
    <>
      <header className="page-head">
        <h1 className="page-title">Staff dashboard</h1>
      </header>

      {error && <p className="alert" role="alert">{error}</p>}

      <div className="card staff-queue">
        <div className="staff-queue-heading"><div><p className="eyebrow">ACTION NEEDED</p><h2>Pending reservation requests</h2></div><span className="badge badge-busy">{pending.length} pending</span></div>
        {pending.length === 0 && <p className="empty">All caught up. New requests show up here.</p>}
        {pending.map((r) => (
          <RequestCard key={r.id} request={r} onApprove={() => decide(r.id, 'approved')} onDecline={() => decide(r.id, 'declined')} />
        ))}
      </div>

      <div className="stats">
        <div className="card"><div className="stat-label">Pending requests</div><div className="stat-value">{data.pending}</div></div>
        <div className="card"><div className="stat-label">Approved this week</div><div className="stat-value">{data.approvedThisWeek}</div></div>
        <div className="card"><div className="stat-label">Rooms with bookings today</div><div className="stat-value">{data.utilization}%</div></div>
      </div>

      <div className="mid">
        <div className="card">
          <h2>Reservation start times</h2>
          <div className="bars">
            {data.busiestHours.map(({ hour, value }) => (
              <div key={hour} className="bar-col">
                <div className="bar" style={{ height: `${(value / max) * 12}rem` }} title={`${value} lab-hours booked`} />
                {hourLabel(hour)}
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <h2>Upcoming request summary</h2>
          <p>{summary ? summary.text : 'Writing summary…'}</p>
        </div>
      </div>

      <div className="card" style={{ marginTop: '1.1rem' }}>
        <h2>Upcoming reservations</h2>
        {data.upcoming.length === 0 && <p className="empty">No approved reservations coming up.</p>}
        {data.upcoming.map((r) => <RequestCard key={r.id} request={r} />)}
      </div>
    </>
  )
}

export default Staff
