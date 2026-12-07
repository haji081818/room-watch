import { useEffect, useState } from 'react'
import NavBar from './components/NavBar.jsx'
import Login from './pages/Login.jsx'
import FindLab from './pages/FindLab.jsx'
import Availability from './pages/Availability.jsx'
import MyRequests from './pages/MyRequests.jsx'
import Staff from './pages/Staff.jsx'
import Schedules from './pages/Schedules.jsx'
import { api, getToken, clearToken } from './api.js'
import './App.css'

const MEMBER_TABS = [['find', 'Find a lab'], ['availability', 'Availability'], ['requests', 'My requests']]
const STAFF_TABS = [['availability', 'Availability'], ['schedules', 'Schedules'], ['staff', 'Staff']]

function App() {
  const [user, setUser] = useState(null)
  const [booting, setBooting] = useState(Boolean(getToken()))
  const [page, setPage] = useState('find')

  useEffect(() => {
    if (!getToken()) return
    api('/auth/me')
      .then((d) => { setUser(d.user); setPage(d.user.role === 'staff' ? 'staff' : 'find') })
      .catch(() => clearToken())
      .finally(() => setBooting(false))
  }, [])

  useEffect(() => {
    const out = () => setUser(null)
    window.addEventListener('rw-logout', out)
    return () => window.removeEventListener('rw-logout', out)
  }, [])

  if (booting) return null

  if (!user) {
    return <div className="shell"><Login onLogin={(u) => { setUser(u); setPage(u.role === 'staff' ? 'staff' : 'find') }} /></div>
  }

  const logout = () => { clearToken(); setUser(null) }
  const isStaff = user.role === 'staff'

  return (
    <div className="shell">
      <NavBar tabs={isStaff ? STAFF_TABS : MEMBER_TABS} page={page} onNavigate={setPage} user={user} onLogout={logout} />
      <main>
        {page === 'find' && !isStaff && <FindLab />}
        {page === 'availability' && <Availability />}
        {page === 'requests' && !isStaff && <MyRequests />}
        {page === 'schedules' && isStaff && <Schedules />}
        {page === 'staff' && isStaff && <Staff />}
      </main>
    </div>
  )
}

export default App
