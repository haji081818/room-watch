import { useEffect, useState } from 'react'
import NavBar from './components/NavBar.jsx'
import Login from './pages/Login.jsx'
import FindLab from './pages/FindLab.jsx'
import MyRequests from './pages/MyRequests.jsx'
import Staff from './pages/Staff.jsx'
import StaffReservations from './pages/StaffReservations.jsx'
import StaffAccounts from './pages/StaffAccounts.jsx'
import Schedules from './pages/Schedules.jsx'
import { api, getToken, clearToken } from './api.js'
import './App.css'
import './Campus.css'
import './Schedules.css'

const MEMBER_TABS = [['find', 'Find a lab'], ['requests', 'My reservations']]
const STAFF_TABS = [
  ...MEMBER_TABS,
  ['reservations', 'Approvals'],
  ['schedules', 'Class schedule'],
  ['staff', 'Utilization'],
  ['accounts', 'Accounts'],
]

function App() {
  const [user, setUser] = useState(null)
  const [booting, setBooting] = useState(Boolean(getToken()))
  const [page, setPage] = useState('find')

  useEffect(() => {
    if (!getToken()) return
    let active = true
    api('/auth/me')
      .then(({ user }) => { if (active) setUser(user) })
      .catch(() => { if (active) clearToken() })
      .finally(() => { if (active) setBooting(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    const logout = () => { setUser(null); setPage('find') }
    window.addEventListener('rw-logout', logout)
    return () => window.removeEventListener('rw-logout', logout)
  }, [])

  const logout = () => {
    clearToken()
    setUser(null)
    setPage('find')
  }

  const navigate = (nextPage) => {
    setPage(nextPage)
    window.scrollTo(0, 0)
  }
  const isStaff = user?.role === 'staff'
  const mainLayout = user && page === 'find' ? '' : ' campus-width'

  return (
    <>
      <a className="campus-skip-link" href="#main">Skip to content</a>
      <NavBar tabs={user ? (isStaff ? STAFF_TABS : MEMBER_TABS) : []} page={page} onNavigate={navigate} user={user} onLogout={logout} />
      <main id="main" tabIndex={-1} className={`page-content${mainLayout}${user ? '' : ' campus-entry'}`} key={page}>
        {booting && <p className="campus-session-loading" role="status">Checking your session…</p>}
        {!booting && !user && <Login onLogin={setUser} />}
        {user && page === 'find' && <FindLab onNavigate={navigate} />}
        {user && page === 'requests' && <MyRequests onNavigate={navigate} />}
        {isStaff && page === 'schedules' && <Schedules />}
        {isStaff && page === 'staff' && <Staff />}
        {isStaff && page === 'reservations' && <StaffReservations />}
        {isStaff && page === 'accounts' && <StaffAccounts user={user} />}
      </main>
    </>
  )
}

export default App
