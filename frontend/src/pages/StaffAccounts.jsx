import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api.js'

const REFRESH_INTERVAL = 30000
const ROLE_FILTERS = [
  ['all', 'All'],
  ['student', 'Students'],
  ['faculty', 'Faculty'],
  ['staff', 'Staff'],
]
const EMPTY_FORM = { name: '', email: '', role: 'student', password: '' }

function StaffAccounts({ user }) {
  const [accounts, setAccounts] = useState([])
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [form, setForm] = useState(null)
  const [formError, setFormError] = useState('')
  const [confirmingId, setConfirmingId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [working, setWorking] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState(null)
  const refreshInFlightRef = useRef(false)
  const refreshRequestedRef = useRef(false)

  const refresh = useCallback(async () => {
    if (refreshInFlightRef.current) {
      refreshRequestedRef.current = true
      return
    }

    refreshInFlightRef.current = true
    setRefreshing(true)
    try {
      do {
        refreshRequestedRef.current = false
        try {
          const result = await api('/staff/accounts')
          setAccounts(result.accounts)
          setHasLoaded(true)
          setLastUpdated(new Date())
          setError('')
        } catch (err) {
          setError(err.message)
        }
      } while (refreshRequestedRef.current)
    } finally {
      setLoading(false)
      setRefreshing(false)
      refreshInFlightRef.current = false
    }
  }, [])

  useEffect(() => {
    const initialLoad = setTimeout(() => { void refresh() }, 0)
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    const interval = setInterval(refreshWhenVisible, REFRESH_INTERVAL)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      clearTimeout(initialLoad)
      clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [refresh])

  const visibleAccounts = useMemo(() => {
    const term = search.trim().toLowerCase()
    return accounts.filter(
      (account) =>
        (roleFilter === 'all' || account.role === roleFilter) &&
        [account.name, account.email, account.role].some((value) =>
          value.toLowerCase().includes(term),
        ),
    )
  }, [accounts, search, roleFilter])

  const updateForm = (field) => (event) =>
    setForm((current) => ({ ...current, [field]: event.target.value }))

  const createAccount = async (event) => {
    event.preventDefault()
    setWorking(true)
    setFormError('')
    setToast('')
    try {
      const { account } = await api('/staff/accounts', { method: 'POST', body: form })
      setAccounts((current) => [...current, account])
      setForm(null)
      setSearch('')
      setRoleFilter('all')
      setToast(`Account created for ${account.name}.`)
      await refresh()
    } catch (err) {
      setFormError(err.message)
    } finally {
      setWorking(false)
    }
  }

  const deactivate = async (account) => {
    setWorking(true)
    setError('')
    setToast('')
    try {
      await api(`/staff/accounts/${account.id}/deactivate`, { method: 'PUT' })
      setAccounts((current) =>
        current.map((item) =>
          item.id === account.id ? { ...item, active: false } : item,
        ),
      )
      setConfirmingId(null)
      setToast(`${account.name} has been deactivated.`)
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="staff-dashboard staff-list-page">
      <header className="staff-hero">
        <p className="staff-eyebrow">COT Comlab · Staff</p>
        <h1>Accounts</h1>
        <p>Create accounts and deactivate access when needed.</p>
      </header>

      {toast && <p className="staff-toast staff-toast-success" role="status">{toast}</p>}
      {error && (
        <div className="staff-error" role="alert">
          <span>
            {error}
            {hasLoaded && ' Showing the last successful data; it may be out of date.'}
          </span>
          <button
            type="button"
            className="staff-button staff-button-secondary"
            onClick={() => {
              if (!hasLoaded) setLoading(true)
              refresh()
            }}
          >
            Retry
          </button>
        </div>
      )}

      {form && (
        <section className="staff-card staff-account-create" aria-labelledby="create-account-heading">
          <h2 id="create-account-heading">New account</h2>
          <form className="staff-account-form" onSubmit={createAccount}>
            <label>
              <span>Full name</span>
              <input value={form.name} onChange={updateForm('name')} maxLength={100} required autoFocus />
            </label>
            <label>
              <span>Email</span>
              <input type="email" value={form.email} onChange={updateForm('email')} maxLength={150} autoComplete="off" required />
            </label>
            <label>
              <span>Role</span>
              <select value={form.role} onChange={updateForm('role')}>
                <option value="student">Student</option>
                <option value="faculty">Faculty</option>
                <option value="staff">Staff</option>
              </select>
            </label>
            <label>
              <span>Password (8+ characters)</span>
              <input type="password" value={form.password} onChange={updateForm('password')} minLength={8} autoComplete="new-password" required />
            </label>
            {formError && <p className="staff-account-form-error" role="alert">{formError}</p>}
            <div className="staff-actions">
              <button type="submit" className="staff-button staff-button-primary" disabled={working}>
                {working ? 'Creating…' : 'Create account'}
              </button>
              <button type="button" className="staff-button staff-button-secondary" disabled={working} onClick={() => setForm(null)}>
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="staff-card" aria-labelledby="accounts-heading">
        <div className="staff-card-heading staff-reservations-heading">
          <div>
            <h2 id="accounts-heading">User accounts</h2>
            <p>{hasLoaded ? `${accounts.length} total` : loading ? 'Loading…' : 'Unavailable'}</p>
            {lastUpdated && (
              <p className="staff-updated">
                Updated {lastUpdated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · Auto-refreshes every 30 seconds
              </p>
            )}
          </div>
          <div className="staff-accounts-tools">
            <label className="staff-account-search">
              <span>Search accounts</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Name, email, or role"
              />
            </label>
            <button
              type="button"
              className="staff-button staff-button-secondary"
              disabled={refreshing || working}
              onClick={() => void refresh()}
            >
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
            <button
              type="button"
              className="staff-button staff-button-primary"
              disabled={working || Boolean(form)}
              onClick={() => {
                setForm(EMPTY_FORM)
                setFormError('')
                setToast('')
              }}
            >
              Add account
            </button>
          </div>
        </div>

        <div className="staff-filter-list" role="group" aria-label="Filter accounts by role">
          {ROLE_FILTERS.map(([role, label]) => (
            <button
              type="button"
              key={role}
              className={`staff-button${roleFilter === role ? ' staff-button-primary' : ' staff-button-secondary'}`}
              aria-pressed={roleFilter === role}
              onClick={() => {
                setConfirmingId(null)
                setRoleFilter(role)
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {loading && !hasLoaded ? (
          <div className="staff-skeleton-list" aria-label="Loading accounts">
            <span className="staff-skeleton" />
            <span className="staff-skeleton" />
            <span className="staff-skeleton" />
          </div>
        ) : !hasLoaded ? (
          <p className="staff-empty" role="status">Accounts could not be loaded.</p>
        ) : visibleAccounts.length ? (
          <div className="staff-account-list">
            {visibleAccounts.map((account) => {
              const isCurrentUser = account.id === user.id
              return (
                <article className="staff-account-row" key={account.id}>
                  <div className="staff-account-identity">
                    <h3>{account.name}</h3>
                    <p>{account.email}</p>
                  </div>
                  <span className="staff-account-role">{account.role}</span>
                  <span className={`staff-chip ${account.active ? 'staff-chip-free' : 'staff-chip-maintenance'}`}>
                    {account.active ? 'Active' : 'Inactive'}
                  </span>
                  <div className="staff-account-action">
                    {isCurrentUser ? (
                      <span className="staff-muted">Your account</span>
                    ) : account.active && confirmingId === account.id ? (
                      <div className="staff-actions">
                        <button
                          type="button"
                          className="staff-button staff-button-primary"
                          disabled={working}
                          onClick={() => deactivate(account)}
                        >
                          {working ? 'Deactivating…' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          className="staff-button staff-button-secondary"
                          disabled={working}
                          onClick={() => setConfirmingId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : account.active ? (
                      <button
                        type="button"
                        className="staff-button staff-button-secondary"
                        disabled={working}
                        onClick={() => setConfirmingId(account.id)}
                      >
                        Deactivate
                      </button>
                    ) : (
                      <span className="staff-muted">Sign-in disabled</span>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <p className="staff-empty" role="status">No accounts match your search or filter.</p>
        )}
      </section>
    </section>
  )
}

export default StaffAccounts
