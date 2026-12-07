import { fmtDate, timeRange, cap } from '../utils.js'

const BADGE = { approved: 'badge-free', pending: 'badge-busy', declined: 'badge-cancelled' }

// One request, laid out like the result cards on Find a lab.
// While `phase` is set the card is being cancelled: red border and a red "Cancelled" badge.
function MyRequestCard({ request, phase, onCancel }) {
  const { roomName, date, startTime, endTime, students, classType, status } = request
  const cancelled = Boolean(phase)
  return (
    <div className={`card result request-tile${cancelled ? ' cancelled' : ''}${phase === 'leaving' ? ' leaving' : ''}`}>
      <div>
        <div className="result-title">
          <span className={`badge ${cancelled ? 'badge-cancelled' : BADGE[status] || 'badge-rank'}`}>
            {cancelled ? 'Cancelled' : cap(status)}
          </span>
          {roomName}
        </div>
        <p className="meta">{fmtDate(date)} · {timeRange(startTime, endTime)}</p>
        <p className="reason">{students} students · {classType}</p>
      </div>
      {!cancelled && ['pending', 'approved'].includes(status) && (
        <button className="btn" onClick={onCancel}>Cancel</button>
      )}
    </div>
  )
}

export default MyRequestCard
