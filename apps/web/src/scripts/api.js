// The backend is always reached through /api on the same address and port
// that served this page: nginx proxies it in Docker (docker/nginx.conf) and
// Vite proxies it in dev (vite.config.js). So the frontend never needs to know
// the backend's host or port, and prod/NPE can run side by side on any ports.
const backendUrl = '/api'

// Kept for callers that pass the host around (e.g. addAServer).
export const backendHost = window.location.hostname

const TOKEN_KEY = 'carrier-token'

// Fired when the backend rejects our token, so the app can show the sign-in screen.
export const SIGNED_OUT_EVENT = 'carrier:signed-out'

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

// Ends every session of this account (other browsers and devices too), then
// signs out here.
export async function signOutEverywhere() {
    const response = await apiFetch('/auth/logout-all', {method: 'POST'})
    if (!response.ok) throw new Error(await errorMessage(response))
    signOut()
}

// Records that this account has seen the first-sign-in tour, so it isn't
// shown again (on any device).
export async function markOnboarded() {
    const response = await apiFetch('/auth/onboarded', {method: 'POST'})
    if (!response.ok) throw new Error(await errorMessage(response))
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

// The signed-in user, or null if there's no valid session:
// { username, isAdmin, groups: [names], permissions: [feature keys] }
export async function getCurrentUser() {
    if (!getToken()) return null
    const response = await apiFetch('/auth/me')
    if (!response.ok) return null
    return response.json()
}

// Runs a named command on the server (see the backend's actions.js). The
// backend checks the user's groups first and answers 403 if they can't. The
// response streams the command's output, ending with "[exit code: N]".
export function runAction(name, params = {}) {
    return apiFetch(`/action/${encodeURIComponent(name)}`, {
        method: 'POST',
        body: JSON.stringify({params}),
    })
}

// Reads an error message from a JSON error response.
export async function errorMessage(response, fallback = 'Something went wrong') {
    const data = await response.json().catch(() => ({}))
    return data.error || `${fallback} (HTTP ${response.status})`
}

export const register = (username, password, setupCode) =>
    postCredentials('/auth/register', {username, password, setupCode})
export const signIn = (username, password) =>
    postCredentials('/auth/login', {username, password})
