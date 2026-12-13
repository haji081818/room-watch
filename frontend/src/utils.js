// Accepts minutes since midnight (420) or a time string ("07:00" / "07:00:00")
export const mins = (t) => (typeof t === 'number' ? t : Number(String(t).split(':')[0]) * 60 + Number(String(t).split(':')[1]))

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

export function campusTime(now = new Date()) {
  const campus = new Date(now.getTime() + 8 * 60 * 60 * 1000)
  const local = campus.toISOString()
  return {
    date: local.slice(0, 10),
    minutes: campus.getUTCHours() * 60 + campus.getUTCMinutes(),
    dateTime: `${local.slice(0, 19)}+08:00`,
  }
}

export function nextCampusSlot() {
  const { date, minutes } = campusTime()
  const next = Math.max(7 * 60, (Math.floor(minutes / 30) + 1) * 30)
  if (next > 18 * 60) {
    const tomorrow = new Date(Date.parse(date) + 24 * 60 * 60 * 1000)
    return { date: tomorrow.toISOString().slice(0, 10), start: '07:00', end: '08:00', students: 5 }
  }
  const clock = (value) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
  return { date, start: clock(next), end: clock(next + 60), students: 5 }
}

export function scrollToElement(target, offset = 24, onComplete) {
  if (!target) {
    onComplete?.()
    return () => {}
  }

  const startY = window.scrollY
  const targetY = Math.max(
    0,
    startY + target.getBoundingClientRect().top - offset,
  )
  const distance = targetY - startY
  const reducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)',
  ).matches

  if (reducedMotion) {
    window.scrollTo(0, targetY)
    onComplete?.()
    return () => {}
  }

  const duration = 500
  const startTime = performance.now()
  let frame = 0
  const animate = (time) => {
    const progress = Math.min((time - startTime) / duration, 1)
    const eased =
      progress < 0.5
        ? 4 * progress * progress * progress
        : 1 - Math.pow(-2 * progress + 2, 3) / 2
    window.scrollTo(0, startY + distance * eased)
    if (progress < 1) frame = requestAnimationFrame(animate)
    else onComplete?.()
  }

  frame = requestAnimationFrame(animate)
  return () => cancelAnimationFrame(frame)
}
