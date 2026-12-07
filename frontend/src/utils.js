// Accepts minutes since midnight (420) or a time string ("07:00" / "07:00:00")
const mins = (t) => (typeof t === 'number' ? t : Number(String(t).split(':')[0]) * 60 + Number(String(t).split(':')[1]))

export function time12(t, meridiem = true) {
  const m = mins(t)
  const h = Math.floor(m / 60)
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')}${meridiem ? (h < 12 ? ' AM' : ' PM') : ''}`
}

// "1:00 to 2:30 PM" when both are in the same half of the day, otherwise "11:00 AM to 1:00 PM"
export function timeRange(a, b) {
  const same = (mins(a) < 720) === (mins(b) < 720)
  return `${time12(a, !same)} to ${time12(b)}`
}

export const fmtDate = (d) =>
  new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

export const todayISO = () => {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}

export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
