import { campusTime } from '../utils.js'

function SlotFields({ defaults, capacity = 1000, disabled = false }) {
  return (
    <>
      <label>Date<input name="date" type="date" min={campusTime().date} defaultValue={defaults.date} disabled={disabled} required /></label>
      <label>Start time<input name="start" type="time" min="07:00" max="19:00" defaultValue={defaults.start} disabled={disabled} required /></label>
      <label>End time<input name="end" type="time" min="07:00" max="19:00" defaultValue={defaults.end} disabled={disabled} required /></label>
      <label>Number of people<input name="students" type="number" min="1" max={capacity} defaultValue={Math.min(defaults.students, capacity)} disabled={disabled} required /></label>
    </>
  )
}

export default SlotFields
