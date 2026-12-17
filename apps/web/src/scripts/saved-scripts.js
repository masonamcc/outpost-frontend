import {apiFetch, errorMessage} from './api.js'

// Saved scripts and running them on saved servers (see the backend's scripts.js).

async function request(method, path, body) {
    const response = await apiFetch(`/scripts${path}`, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!response.ok) throw new Error(await errorMessage(response))
    return response.json()
}

// [{ id, name, description, content, createdBy, createdAt, updatedBy, updatedAt }]
export const listScripts = () => request('GET', '')
// script: { name, description, content }
export const createScript = (script) => request('POST', '', script)
export const updateScript = (id, changes) => request('PATCH', `/${encodeURIComponent(id)}`, changes)
export const deleteScript = (id) => request('DELETE', `/${encodeURIComponent(id)}`)

// Runs a saved script ({scriptId}) or unsaved text ({content}) on another
// machine over SSH. login: { user, password, ipAddress }. Returns the
// streaming response (output, ending with "[exit code: N]").
export function runScript({scriptId, content}, login, sudo) {
    return apiFetch('/scripts/run', {
        method: 'POST',
        body: JSON.stringify({scriptId, content, ...login, sudo}),
    })
}

// The SSH username last used for each server, so it's filled in next time.
// Passwords are never kept.
const LAST_USER_KEY = 'carrier-script-users'

export function lastSshUser(ipAddress) {
    try {
        return JSON.parse(localStorage.getItem(LAST_USER_KEY) || '{}')[ipAddress] || ''
    } catch {
        return ''
    }
}

export function rememberSshUser(ipAddress, user) {
    try {
        const users = JSON.parse(localStorage.getItem(LAST_USER_KEY) || '{}')
        users[ipAddress] = user
        localStorage.setItem(LAST_USER_KEY, JSON.stringify(users))
    } catch {
        // not important
    }
}
