import { cap } from '../utils.js'
import NotificationBell from './NotificationBell.jsx'

function NavBar({ tabs, page, onNavigate, user, onLogout }) {
  return (
    <nav className="nav" aria-label="Main">
      <span className="nav-brand">RoomWatch</span>
      <div className="nav-links">
        {tabs.map(([key, label]) => (
          <button key={key} type="button" className="nav-tab" aria-current={page === key ? 'page' : undefined} onClick={() => onNavigate(key)}>
            {label}
          </button>
        ))}
      </div>
      <div className="nav-user">
        <NotificationBell user={user} onNavigate={onNavigate} />
        <span>
          <span className="nav-user-prefix">Signed in as </span>{cap(user.role)} · <button className="link-btn" onClick={onLogout}>Sign out</button>
        </span>
      </div>
    </nav>
  )
}

export default NavBar
