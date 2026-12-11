import { cap, fmtDate, timeRange } from '../utils.js'

const STATUS_BADGE = {
  pending: 'badge-request-pending',
  approved: 'badge-request-approved',
  declined: 'badge-request-declined',
  cancelled: 'badge-request-cancelled',
}

function DetailIcon({ name }) {
  const paths = {
    date: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
    time: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    students: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
    type: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></>,
  }

  return (
    <svg className="request-detail-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  )
}

function MyRequestCard({ request, onViewDetails, onViewReason, onCancel, onDelete, onFindAnother }) {
  const { roomName, date, startTime, endTime, students, classType, status } = request
  const declineReason = request.declineReason || request.decisionReason || request.rejectionReason
  const statusCopy = {
    pending: 'Awaiting staff review.',
    approved: 'This reservation is approved.',
    declined: 'This request was declined by staff.',
    cancelled: 'This request has been cancelled.',
  }[status]

  return (
    <article className={`card request-card request-card-${status}`}>
      <div className="request-card-top">
        <h3>{roomName}</h3>
        <span className={`badge ${STATUS_BADGE[status] || 'badge-rank'}`}>
          {cap(status)}
        </span>
      </div>

      <div className="request-details-grid">
        <div className="request-detail-item">
          <DetailIcon name="date" />
          <span><small>Date</small><strong>{fmtDate(date)}</strong></span>
        </div>
        <div className="request-detail-item">
          <DetailIcon name="time" />
          <span><small>Time</small><strong>{timeRange(startTime, endTime)}</strong></span>
        </div>
        <div className="request-detail-item">
          <DetailIcon name="students" />
          <span><small>Students</small><strong>{students}</strong></span>
        </div>
        <div className="request-detail-item">
          <DetailIcon name="type" />
          <span><small>Room type</small><strong>{classType}</strong></span>
        </div>
      </div>

      <p className="request-purpose">
        <strong>Purpose:</strong> {request.purpose || 'Purpose not provided.'}
      </p>

      <div className={`request-status-message request-status-message-${status}`} role="status">
        <span className="request-status-mark" aria-hidden="true" />
        <span>{statusCopy}</span>
      </div>

      {status === 'declined' && declineReason && (
        <p className="request-decline-reason"><strong>Staff reason:</strong> {declineReason}</p>
      )}

      <div className="request-card-actions">
        {['pending', 'approved', 'cancelled'].includes(status) && (
          <button className="request-text-action" type="button" onClick={onViewDetails}>View details</button>
        )}
        {status === 'declined' && (
          <button className="request-text-action" type="button" onClick={onViewReason}>View reason</button>
        )}
        {status === 'declined' && (
          <button className="btn btn-primary" type="button" onClick={onFindAnother}>Find another room</button>
        )}
        {['declined', 'cancelled'].includes(status) && (
          <button className="btn btn-danger" type="button" onClick={onDelete}>Delete request</button>
        )}
        {['pending', 'approved'].includes(status) && (
          <button className="btn btn-request-cancel" type="button" onClick={onCancel}>Cancel request</button>
        )}
      </div>
    </article>
  )
}

export default MyRequestCard
