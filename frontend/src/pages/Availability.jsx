import { useEffect, useState } from 'react'
import LabCard from '../components/LabCard.jsx'
import { api } from '../api.js'

function Availability() {
  const [rooms, setRooms] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    const load = () =>
      api('/availability')
        .then((d) => { if (alive) { setRooms(d.rooms); setError('') } })
        .catch((e) => { if (alive) setError(e.message) })
    load()
    const timer = setInterval(load, 30000)
    return () => { alive = false; clearInterval(timer) }
  }, [])

  return (
    <>
      <h1 className="page-title">Lab availability today</h1>
      <p className="page-sub">Status comes from the class schedule and approved reservations. It refreshes every 30 seconds.</p>
      {error && <p className="alert" role="alert">{error}</p>}
      {!rooms && !error && <p className="empty">Loading labs…</p>}
      <div className="lab-grid">{rooms?.map((lab) => <LabCard key={lab.id} lab={lab} />)}</div>
      <div className="legend">
        <span className="badge badge-free">Free</span>
        <span className="badge badge-busy">In use</span>
        <span className="badge badge-reserved">Reserved</span>
      </div>
    </>
  )
}

export default Availability
