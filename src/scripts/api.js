// The backend is always reached through /api on the same address and port
// that served this page: nginx proxies it in Docker (docker/nginx.conf) and
// Vite proxies it in dev (vite.config.js). So the frontend never needs to know
// the backend's host or port, and prod/NPE can run side by side on any ports.
const backendUrl = '/api'

// Kept for callers that pass the host around (e.g. addAServer).
export const backendHost = window.location.hostname

const TOKEN_KEY = 'outpost-token'

// Fired when the backend rejects our token, so the app can show the sign-in screen.
export const SIGNED_OUT_EVENT = 'outpost:signed-out'

export function getToken() {
    return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token) {
    localStorage.setItem(TOKEN_KEY, token)
}

export function signOut() {
    localStorage.removeItem(TOKEN_KEY)
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT))
}

// fetch() against the backend with the session token attached.
export async function apiFetch(path, options = {}) {
    const headers = {...options.headers}
    const token = getToken()
    if (token) headers.Authorization = `Bearer ${token}`
    if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json'

    const response = await fetch(`${backendUrl}${path}`, {...options, headers})

    if (response.status === 401 && token) signOut()
    return response
}

async function postCredentials(path, body) {
    const response = await apiFetch(path, {
        method: 'POST',
        body: JSON.stringify(body),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`)
    setToken(data.token)
    return data.username
}

// Returns { setupRequired } — true when no account exists yet.
export async function getAuthStatus() {
    const response = await apiFetch('/auth/status')
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return response.json()
}

// Returns the signed-in username, or null if there's no valid session.
export async function getCurrentUser() {
    if (!getToken()) return null
    const response = await apiFetch('/auth/me')
    if (!response.ok) return null
    return (await response.json()).username
}

export const register = (username, password, setupCode) =>
    postCredentials('/auth/register', {username, password, setupCode})
export const signIn = (username, password) =>
    postCredentials('/auth/login', {username, password})
