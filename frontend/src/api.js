const BASE = import.meta.env.VITE_API_URL || '/api'
const KEY = 'rw_token'

export const getToken = () => localStorage.getItem(KEY)
export const setToken = (t) => localStorage.setItem(KEY, t)
export const clearToken = () => localStorage.removeItem(KEY)

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (res.status === 401 && getToken()) {
    clearToken()
    window.dispatchEvent(new Event('rw-logout'))
  }
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.')
  return data
}
