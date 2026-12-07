import { useCallback, useEffect, useState } from 'react'
import MyRequestCard from '../components/MyRequestCard.jsx'
import { api } from '../api.js'

function MyRequests() {
  const [items, setItems] = useState(null)
  const [phase, setPhase] = useState({}) // request id -> 'cancelled' (red border) | 'leaving' (fading out)
  const [error, setError] = useState('')

  // Cancelled requests are hidden here. Staff still keep them in the database.
  const load = useCallback(
    () => api('/reservations/mine').then((d) => setItems(d.reservations.filter((r) => r.status !== 'cancelled'))).catch((e) => setError(e.message)),
    [],
  )
  useEffect(() => { load() }, [load])

  const setCardPhase = (id, value) =>
    setPhase((p) => { const next = { ...p }; if (value) next[id] = value; else delete next[id]; return next })

  const cancel = async (id) => {
    setError('')
    setCardPhase(id, 'cancelled') // red border + "Cancelled" badge right away
    try {
      await api(`/reservations/${id}/cancel`, { method: 'PATCH' })
    } catch (e) {
      setCardPhase(id, null) // server refused: put the card back to normal
      setError(e.message)
      return
    }
    setTimeout(() => setCardPhase(id, 'leaving'), 1000)
    setTimeout(() => { setItems((list) => list.filter((r) => r.id !== id)); setCardPhase(id, null) }, 1300)
  }

  return (
    <>
      <h1 className="page-title">My requests</h1>
      <p className="page-sub">Labs you asked for and what staff decided.</p>
      {error && <p className="alert" role="alert">{error}</p>}
      {items === null && !error && <p className="empty">Loading…</p>}
      {items?.length === 0 && <div className="card"><p className="empty" style={{ margin: 0 }}>No requests yet. Find a lab and request it.</p></div>}
      {items?.map((r) => <MyRequestCard key={r.id} request={r} phase={phase[r.id]} onCancel={() => cancel(r.id)} />)}
    </>
  )
}

export default MyRequests
