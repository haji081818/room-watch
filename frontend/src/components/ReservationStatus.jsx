import { cap } from '../utils.js'

const STATUS_TONE = {
  approved: 'free',
  pending: 'pending',
  declined: 'maintenance',
  cancelled: 'closed',
}

export default function ReservationStatus({ status }) {
  return <span className={`campus-status status-${STATUS_TONE[status] ?? 'closed'}`}>{cap(status)}</span>
}
