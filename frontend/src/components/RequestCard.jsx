import { fmtDate, timeRange, cap } from "../utils.js";

const STATUS_BADGE = {
  approved: "badge badge-free",
  pending: "badge badge-busy",
};

function RequestCard({
  request,
  showUser = true,
  onApprove,
  onDecline,
  onCancel,
}) {
  const { userName, roomName, date, startTime, endTime, status, students } =
    request;
  const when = `${fmtDate(date)}, ${timeRange(startTime, endTime)}`;
  return (
    <div className="request-row">
      <div>
        <h3>{showUser ? userName : roomName}</h3>
        <p>
          {showUser
            ? `${roomName} · ${when}`
            : `${when} · ${students} students`}
        </p>
      </div>
      {status === "pending" && onApprove && onDecline ? (
        <div className="actions">
          <button className="btn btn-primary" onClick={onApprove}>
            Approve
          </button>
          <button className="btn" onClick={onDecline}>
            Decline
          </button>
        </div>
      ) : (
        <div className="actions">
          <span className={STATUS_BADGE[status] || `status-${status}`}>
            {cap(status)}
          </span>
          {onCancel && ["pending", "approved"].includes(status) && (
            <button className="btn" onClick={onCancel}>
              Cancel
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default RequestCard;
