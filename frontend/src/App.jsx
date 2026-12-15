import { useEffect, useState } from 'react'
import NavBar from './components/NavBar.jsx'
import { SkeletonRows } from './components/Skeleton.jsx'
import Login from './pages/Login.jsx'
import Home from './pages/Home.jsx'
import FindLab from './pages/FindLab.jsx'
import Availability from './pages/Availability.jsx'
import HomeFooter from './components/HomeFooter.jsx'
import MyRequests from './pages/MyRequests.jsx'
import Staff from './pages/Staff.jsx'
import StaffReservations from './pages/StaffReservations.jsx'
import StaffAccounts from './pages/StaffAccounts.jsx'
import Schedules from './pages/Schedules.jsx'
import { api, getToken, clearToken } from './api.js'
import './App.css'
import './Campus.css'
import './Schedules.css'
import './Availability.css'
import './Interactions.css'
import './RequestTools.css'
import './MyRequests.css'

const MEMBER_TABS = [['home', 'Home'], ['find', 'Find a lab'], ['availability', 'Availability'], ['requests', 'My reservations']]
const STAFF_TABS = [
  ...MEMBER_TABS.filter(([key]) => key !== 'find' && key !== 'requests'),
  ['reservations', 'Approvals'],
  ['schedules', 'Class schedule'],
  ['staff', 'Utilization'],
  ['accounts', 'Accounts'],
]

function App() {
  const [user, setUser] = useState(null)
  const [booting, setBooting] = useState(Boolean(getToken()))
  const [page, setPage] = useState('home')
  const [notificationRequest, setNotificationRequest] = useState(null)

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
    const logout = () => { setUser(null); setNotificationRequest(null); setPage('home') }
    window.addEventListener('rw-logout', logout)
    return () => window.removeEventListener('rw-logout', logout)
  }, [])

  const logout = () => {
    clearToken()
    setUser(null)
    setNotificationRequest(null)
    setPage('home')
  }

  const navigate = (nextPage, request = null) => {
    setNotificationRequest(request)
    setPage(nextPage)
    window.scrollTo(0, 0)
  }
  const isStaff = user?.role === 'staff'
  const mainLayout = user && page === 'find' ? 'page-content' : 'page-content campus-width'

  return (
    <>
      <a className="campus-skip-link" href="#main">Skip to content</a>
      <NavBar tabs={user ? (isStaff ? STAFF_TABS : MEMBER_TABS) : []} page={page} onNavigate={navigate} user={user} onLogout={logout} />
      <main id="main" tabIndex={-1} className={`${mainLayout}${user ? '' : ' campus-entry'}`} key={page}>
        {booting && (
          <div className="campus-panel campus-session-loading">
            <SkeletonRows label="Checking your session…" count={2} />
          </div>
        )}
        {!booting && !user && <Login onLogin={setUser} />}
        {user && page === 'home' && <Home onNavigate={navigate} isStaff={isStaff} />}
        {user && page === 'find' && <FindLab onNavigate={navigate} />}
        {user && page === 'availability' && <Availability onNavigate={navigate} />}
        {user && page === 'requests' && (
          <MyRequests
            key={notificationRequest ? `${notificationRequest.id}:${notificationRequest.status}` : 'requests'}
            initialStatus={notificationRequest?.status}
            onNavigate={navigate}
          />
        )}
        {isStaff && page === 'schedules' && <Schedules />}
        {isStaff && page === 'staff' && <Staff />}
        {isStaff && page === 'reservations' && <StaffReservations />}
        {isStaff && page === 'accounts' && <StaffAccounts user={user} />}
      </main>
      {user && <HomeFooter onNavigate={navigate} variant={page === 'home' ? 'home' : 'page'} isStaff={isStaff} />}
    </>
  )
}

export default App
