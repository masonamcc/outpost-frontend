import {apiFetch, errorMessage} from './api.js'

// Accounts and groups (admins only; see the backend's access.js).

async function request(method, path, body) {
    const response = await apiFetch(`/admin${path}`, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!response.ok) throw new Error(await errorMessage(response))
    return response.json()
}

export const listUsers = () => request('GET', '/users')
export const createUser = (user) => request('POST', '/users', user)
// changes: { password?, groups? }
export const updateUser = (username, changes) => request('PATCH', `/users/${encodeURIComponent(username)}`, changes)
export const deleteUser = (username) => request('DELETE', `/users/${encodeURIComponent(username)}`)
// Signs the account out everywhere, without changing its password.
export const revokeSessions = (username) => request('POST', `/users/${encodeURIComponent(username)}/revoke-sessions`)

// { features: [{key, label, description}], groups: [{id, name, permissions, builtIn, members}] }
export const listGroups = () => request('GET', '/groups')
export const createGroup = (group) => request('POST', '/groups', group)
// changes: { name?, permissions? }
export const updateGroup = (id, changes) => request('PATCH', `/groups/${encodeURIComponent(id)}`, changes)
export const deleteGroup = (id) => request('DELETE', `/groups/${encodeURIComponent(id)}`)
