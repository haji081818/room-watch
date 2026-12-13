import { useEffect, useState } from 'react'
import { cap, campusTime, time12 } from '../utils.js'
import CampusBrand from './CampusBrand.jsx'
import NotificationBell from './NotificationBell.jsx'

const weekday = new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'Asia/Manila' })

function CampusSession({ user, onLogout, onNavigate }) {
  const [clock, setClock] = useState(campusTime)
  useEffect(() => {
    const timer = setInterval(() => setClock(campusTime()), 1000)
    return () => clearInterval(timer)
  }, [])
  const role = user.role === 'staff' ? 'Facility staff' : cap(user.role)
  const [time, period] = time12(clock.minutes).split(' ')

  return (
    <div className="campus-session">
      <time dateTime={clock.dateTime} title="Philippine time">
        <span>Live {weekday.format(new Date(clock.dateTime))}</span>
        {` ${time}:${clock.dateTime.slice(17, 19)} ${period}`}
      </time>
      <div className="campus-session-controls">
        <NotificationBell key={user.id ?? user.email} user={user} onNavigate={onNavigate} />
        <div className="campus-account">
          <span>{role}</span>
          <button type="button" onClick={onLogout}>Sign out</button>
        </div>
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
        {user && <CampusSession user={user} onLogout={onLogout} onNavigate={onNavigate} />}
      </div>
    </header>
  )
}

export default NavBar
