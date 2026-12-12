import {apiFetch} from './api.js'
import {sshLoginError} from './processors/sshErrors.js'

// Browsing files on saved servers over SSH (see the backend's files.js).
// login: { user, password, ipAddress, sudo }. The password is sent with every
// request and only kept in memory while the Files page is open.

// Errors carry `loginFailed` when the SSH login or sudo didn't work (so the
// page asks for the login again) rather than the path being the problem.
async function post(path, login, body) {
    const response = await apiFetch(`/files${path}`, {
        method: 'POST',
        body: JSON.stringify({...login, ...body}),
    })
    if (response.ok) return response

    const data = await response.json().catch(() => ({}))
    if (response.status === 502) {
        const reason = sshLoginError(data.output, data.exitCode)
        const error = new Error(reason || [data.error, data.output].filter(Boolean).join(' '))
        error.loginFailed = true
        throw error
    }
    throw new Error(data.error || `Something went wrong (HTTP ${response.status})`)
}

// '' = the SSH user's home folder.
// -> { path, entries: [{ name, type, size, modified, mode, owner, group, target?, targetType? }], truncated, total }
export async function listFiles(login, path) {
    return (await post('/list', login, {path})).json()
}

// -> { path, size, truncated, binary, content } (the first 1 MB)
export async function readFile(login, path) {
    return (await post('/read', login, {path})).json()
}

// The whole file as a Blob. onProgress(bytesSoFar, totalBytes).
export async function fetchFile(login, path, onProgress) {
    const response = await post('/download', login, {path})
    const total = Number(response.headers.get('X-File-Size')) || 0
    const reader = response.body.getReader()
    const chunks = []
    let received = 0
    while (true) {
        const {done, value} = await reader.read()
        if (done) break
        chunks.push(value)
        received += value.length
        onProgress?.(received, total)
    }
    if (total && received < total) throw new Error('The download was cut off.')
    return new Blob(chunks)
}

// Saves a Blob through the browser's normal download.
export function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
