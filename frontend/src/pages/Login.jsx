import { useState } from 'react'
import { api, setToken } from '../api.js'

function Login({ onLogin }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const { token, user } = await api('/auth/login', {
        method: 'POST',
        body: { email: form.get('email'), password: form.get('password') },
      })
      setToken(token)
      onLogin(user)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="campus-login" aria-labelledby="sign-in-title">
      <figure className="campus-login-photo">
        <figcaption>Cebu Technological University <strong>Danao Campus</strong></figcaption>
      </figure>
      <div className="campus-login-panel">
        <div className="campus-login-content">
          <h1 id="sign-in-title">Sign in to RoomWatch</h1>
          <p className="campus-login-description">Use your campus account to check lab availability and request reservations.</p>
          <form className="campus-form-stack" onSubmit={submit}>
            <label>Campus email<input name="email" type="email" autoComplete="username" required /></label>
            <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
            {error && <p className="campus-error" role="alert">{error}</p>}
            <button className="campus-primary" type="submit" disabled={busy} aria-busy={busy || undefined}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </form>
          <p className="campus-login-help">Need help signing in? Contact COT staff.</p>
        </div>
      </div>
    </section>
  )
}

export default Login
