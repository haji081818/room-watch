import { cap, fmtDate, timeRange } from '../utils.js'

const STATUS_TONE = {
  pending: 'status-pending',
  approved: 'status-free',
  declined: 'status-maintenance',
  cancelled: 'status-closed',
}

function MyRequestRow({ request, onViewDetails, onViewReason, onCancel, onDelete, onFindAnother }) {
  const { roomName, date, startTime, endTime, students, classType, status } = request

  return (
    <tr role="row">
      <td role="cell">{roomName}<br /><small>{classType}</small></td>
      <td role="cell" className="campus-mono campus-table-time">
        <span className="campus-table-label" aria-hidden="true">When</span>
        {fmtDate(date)}<br />{timeRange(startTime, endTime)}
      </td>
      <td role="cell"><span className="campus-table-label" aria-hidden="true">Purpose</span>{request.purpose || 'Purpose not provided.'}</td>
      <td role="cell" className="campus-mono"><span className="campus-table-label" aria-hidden="true">Group</span>{students}</td>
      <td role="cell">
        <span className={`campus-status ${STATUS_TONE[status] ?? ''}`}>{cap(status)}</span>
        <div className="campus-actions campus-table-actions">
          {['pending', 'approved', 'cancelled'].includes(status) && (
            <button type="button" onClick={onViewDetails}>View details</button>
          )}
          {status === 'declined' && (
            <>
              <button type="button" onClick={onViewReason}>View reason</button>
              <button className="campus-primary" type="button" onClick={onFindAnother}>Find another room</button>
            </>
          )}
          {['declined', 'cancelled'].includes(status) && (
            <button className="btn-danger" type="button" onClick={onDelete}>Delete request</button>
          )}
          {['pending', 'approved'].includes(status) && (
            <button type="button" onClick={onCancel}>Cancel request</button>
          )}
        </div>
      </td>
    </tr>
  )
}

export default MyRequestRow
