import { useEffect, useState } from 'react'
import { cap, campusTime, time12 } from '../utils.js'
import CampusBrand from './CampusBrand.jsx'

const weekday = new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'Asia/Manila' })

function CampusSession({ user, onLogout }) {
  const [clock, setClock] = useState(campusTime)
  useEffect(() => {
    const timer = setInterval(() => setClock(campusTime()), 1000)
    return () => clearInterval(timer)
  }, [])
  const role = user.role === 'staff' ? 'Facility staff' : cap(user.role)
  const [time, period] = time12(clock.minutes).split(' ')

  return (
    <div className="campus-session">
      <time className="campus-mono" dateTime={clock.dateTime} title="Philippine time">
        Live {weekday.format(new Date(clock.dateTime))} {time}:{clock.dateTime.slice(17, 19)} {period}
      </time>
      <div className="campus-account">
        <span>{role}</span>
        <button type="button" onClick={onLogout}>Sign out</button>
      </div>
    </div>
  )
}

function NavBar({ tabs, page, onNavigate, user, onLogout }) {
  return (
    <header className={`campus-header${user ? '' : ' campus-header-entry'}`}>
      <div className={`campus-width campus-header-top${user?.role === 'staff' ? ' campus-header-staff' : ''}`}>
        <CampusBrand />
        {tabs.length > 0 && (
          <nav className="campus-navigation" aria-label="Main">
            {tabs.map(([key, label]) => (
              <button key={key} type="button" aria-current={page === key ? 'page' : undefined} onClick={() => onNavigate(key)}>
                {label}
              </button>
            ))}
          </nav>
        )}
        {user && <CampusSession user={user} onLogout={onLogout} />}
      </div>
    </header>
  )
}

export default NavBar
