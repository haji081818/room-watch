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

  if (!user) {
    return <div className="shell"><Login onLogin={(u) => { setUser(u); setPage(u.role === 'staff' ? 'staff' : 'home') }} /></div>
  }

  const logout = () => { clearToken(); setUser(null) }
  const isStaff = user.role === 'staff'
  const staffConsole = isStaff && STAFF_CONSOLE_PAGES.includes(page)
  const showFooter = page === 'home' || (!staffConsole && MEMBER_FOOTER_PAGES.includes(page))

  return (
    <div className={staffConsole ? 'app-staff' : page === 'home' ? 'app-home' : ''}>
      <div className={`shell${page === 'home' ? ' shell-home' : ''}${showFooter && page !== 'home' ? ' shell-footer-page' : ''}`}>
        <NavBar tabs={staffConsole ? STAFF_DASHBOARD_TABS : isStaff ? STAFF_TABS : MEMBER_TABS} page={page} onNavigate={setPage} user={user} onLogout={logout} />
        <main className="page-content" key={page}>
          {page === 'home' && <Home onNavigate={setPage} />}
          {page === 'find' && <FindLab onNavigate={setPage} />}
          {page === 'availability' && <Availability />}
          {page === 'requests' && <MyRequests onNavigate={setPage} />}
          {page === 'schedules' && isStaff && <Schedules />}
          {page === 'staff' && isStaff && <Staff />}
          {page === 'reservations' && isStaff && <StaffReservations />}
          {page === 'accounts' && isStaff && <StaffAccounts user={user} />}
        </main>
      </div>
      {showFooter && (
        <HomeFooter
          onNavigate={setPage}
          variant={page === 'home' ? 'home' : 'page'}
        />
      )}
    </div>
  )
}

export default App
