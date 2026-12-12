import { cap } from '../utils.js'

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
      <span className="nav-user">
        Signed in as {cap(user.role)} · <button className="link-btn" onClick={onLogout}>Sign out</button>
      </span>
    </nav>
  )
}

export default NavBar
