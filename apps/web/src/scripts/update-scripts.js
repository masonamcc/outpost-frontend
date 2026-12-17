import {apiFetch} from './api.js'

// { supported, updateAvailable, checkedAt, images: [{service, image, current, latest,
//   updateAvailable, changes, note, error}], update: {state, at, log} }
// See updates.js in apps/server. `force` skips the backend's 15-minute
// Docker Hub cache.
export async function getUpdateStatus(force = false) {
    const response = await apiFetch(`/update/status${force ? '?force=1' : ''}`)
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
        const error = new Error(data.error || `Update check failed (${response.status})`)
        error.status = response.status
        throw error
    }
    return data
}

// Starts the update on the server. Carrier restarts partway through.
export async function applyUpdate() {
    const response = await apiFetch('/update/apply', {method: 'POST'})
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.error || `Update failed to start (${response.status})`)
    return data
}
