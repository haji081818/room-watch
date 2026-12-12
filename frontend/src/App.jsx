import { useEffect, useState } from 'react'
import NavBar from './components/NavBar.jsx'
import Login from './pages/Login.jsx'
import FindLab from './pages/FindLab.jsx'
import Availability from './pages/Availability.jsx'
import MyRequests from './pages/MyRequests.jsx'
import Staff from './pages/Staff.jsx'
import StaffReservations from './pages/StaffReservations.jsx'
import StaffAccounts from './pages/StaffAccounts.jsx'
import Schedules from './pages/Schedules.jsx'
import Home from './pages/Home.jsx'
import HomeFooter from './components/HomeFooter.jsx'
import { api, getToken, clearToken } from './api.js'
import './App.css'

const MEMBER_TABS = [['home', 'Home'], ['find', 'Find a room'], ['availability', 'Availability'], ['requests', 'My requests']]
const STAFF_TABS = [['home', 'Home'], ['find', 'Find a room'], ['availability', 'Availability'], ['requests', 'My requests'], ['schedules', 'Schedules'], ['staff', 'Staff']]
const STAFF_DASHBOARD_TABS = [
  ['staff', 'Dashboard'],
  ['reservations', 'Reservations'],
  ['schedules', 'Schedules'],
  ['availability', 'Availability'],
  ['accounts', 'Accounts'],
]
const STAFF_CONSOLE_PAGES = ['staff', 'reservations', 'schedules', 'availability', 'accounts']
const MEMBER_FOOTER_PAGES = ['find', 'availability', 'requests']

function App() {
  const [user, setUser] = useState(null)
  const [booting, setBooting] = useState(Boolean(getToken()))
  const [page, setPage] = useState('find')

  useEffect(() => {
    if (!getToken()) return
    api('/auth/me')
      .then((d) => { setUser(d.user); setPage(d.user.role === 'staff' ? 'staff' : 'home') })
      .catch(() => clearToken())
      .finally(() => setBooting(false))
  }, [])

  useEffect(() => {
    const out = () => setUser(null)
    window.addEventListener('rw-logout', out)
    return () => window.removeEventListener('rw-logout', out)
  }, [])

  if (booting) {
    return (
      <div className="shell app-booting">
        <p role="status">Checking your session…</p>
      </div>
    )
  }

  if (!user) {
    return <div className="shell"><Login onLogin={(u) => { setUser(u); setPage(u.role === 'staff' ? 'staff' : 'home') }} /></div>
  }

  const logout = () => { clearToken(); setUser(null) }
  const isStaff = user.role === 'staff'
  const staffConsole = isStaff && STAFF_CONSOLE_PAGES.includes(page)
  const showFooter = staffConsole || page === 'home' || MEMBER_FOOTER_PAGES.includes(page)

  return (
    <div className={staffConsole ? 'app-staff' : page === 'home' ? 'app-home' : ''}>
      <div className={`shell${page === 'home' ? ' shell-home' : ''}${showFooter && !staffConsole && page !== 'home' ? ' shell-footer-page' : ''}`}>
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
          variant={staffConsole ? 'staff' : page === 'home' ? 'home' : 'page'}
        />
      )}
    </div>
  )
}

export default App
