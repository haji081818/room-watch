import { fmtDate, timeRange, cap } from '../utils.js'

const STATUS_TONE = {
  approved: 'free',
  pending: 'pending',
  declined: 'maintenance',
  cancelled: 'closed',
}

function MyRequestRow({ request, onViewDetails, onViewReason, onCancel, onDelete, onFindAnother }) {
  const { roomName, date, startTime, endTime, students, status, purpose } = request

  return (
    <article className={`request-row request-row-${status}`}>
      <div className="request-row-room">
        <span className="request-row-thumb" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="13" rx="2" />
            <path d="M8 21h8M12 17v4" />
          </svg>
        </span>
        <div className="request-row-main">
          <h3 className="request-row-title">{roomName}</h3>
          <p className="request-row-sub" title={purpose || undefined}>
            {purpose || 'Purpose not provided'}
          </p>
        </div>
      </div>

      <div className="request-row-meta">
        <div className="request-row-cell request-row-date">
          <span className="request-row-label">Date</span>
          <strong>{fmtDate(date)}</strong>
        </div>
        <div className="request-row-cell request-row-time">
          <span className="request-row-label">Time</span>
          <strong>{timeRange(startTime, endTime)}</strong>
        </div>
        <div className="request-row-cell request-row-students">
          <span className="request-row-label">Students</span>
          <strong>{students}</strong>
        </div>
        <div className="request-row-cell request-row-status">
          <span className="request-row-label">Status</span>
          <span className={`campus-status status-${STATUS_TONE[status] ?? 'closed'}`}>{cap(status)}</span>
        </div>
      </div>

      <div className="request-row-actions">
        {['pending', 'approved', 'cancelled'].includes(status) && (
          <button className="request-row-link" type="button" onClick={onViewDetails}>
            View details
          </button>
        )}
        {status === 'declined' && (
          <button className="request-row-link" type="button" onClick={onViewReason}>
            View reason
          </button>
        )}
        {['pending', 'approved'].includes(status) && (
          <button className="request-row-btn request-row-btn-cancel" type="button" onClick={onCancel}>
            Cancel request
          </button>
        )}
        {status === 'declined' && (
          <button className="request-row-btn campus-primary" type="button" onClick={onFindAnother}>
            Find another room
          </button>
        )}
        {['declined', 'cancelled'].includes(status) && (
          <button
            className="request-row-icon-btn"
            type="button"
            onClick={onDelete}
            aria-label={`Delete request for ${roomName}`}
            title="Delete request"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v6m4-6v6" />
            </svg>
          </button>
        )}
      </div>
    </article>
  )
}

export default MyRequestRow
