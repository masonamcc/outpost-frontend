import {apiFetch, getToken, signOut} from './api.js'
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

// Uploads one File into the folder `dir`. XHR rather than fetch, for upload
// progress: onProgress(sentBytes). Never replaces an existing file (error.exists).
// Returns {promise, abort}.
export function uploadFile(login, dir, file, onProgress) {
    const xhr = new XMLHttpRequest()
    const promise = new Promise((resolve, reject) => {
        const info = JSON.stringify({...login, dir, name: file.name})
        const bytes = new TextEncoder().encode(info)
        let binary = ''
        bytes.forEach(b => { binary += String.fromCharCode(b) })

        xhr.open('POST', '/api/files/upload')
        const token = getToken()
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
        xhr.setRequestHeader('Content-Type', 'application/octet-stream')
        xhr.setRequestHeader('X-Carrier-Upload', btoa(binary))
        xhr.upload.onprogress = (e) => onProgress?.(e.loaded)
        xhr.onerror = () => reject(new Error(`Couldn't upload ${file.name}: the connection to Carrier dropped.`))
        xhr.onabort = () => reject(Object.assign(new Error('Upload cancelled.'), {cancelled: true}))
        xhr.onload = () => {
            let data = {}
            try { data = JSON.parse(xhr.responseText) } catch { /* not JSON */ }
            if (xhr.status >= 200 && xhr.status < 300) return resolve(data)
            if (xhr.status === 401 && token) signOut()
            if (xhr.status === 502) {
                const reason = sshLoginError(data.output, data.exitCode)
                return reject(Object.assign(new Error(reason || [data.error, data.output].filter(Boolean).join(' ')), {loginFailed: true}))
            }
            if (xhr.status === 413) return reject(new Error(`${file.name} is too big for the proxy in front of Carrier.`))
            reject(Object.assign(new Error(data.error || `Couldn't upload ${file.name} (HTTP ${xhr.status})`), {exists: xhr.status === 409}))
        }
        xhr.send(file)
    })
    return {promise, abort: () => xhr.abort()}
}

// Deletes `names` (entries of the folder `dir`) for good.
export async function deleteFiles(login, dir, names) {
    return (await post('/delete', login, {dir, names})).json()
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

// Copies or moves `names` (entries of from.dir) into to.dir, on the same or
// another server. from/to: { user, password, ipAddress, sudo, dir }.
// onProgress(bytesDone, totalBytes | null). Errors carry `loginFailed` and
// `side` ('from' | 'to') when a login or sudo didn't work.
export async function transferFiles({from, to, names, mode}, onProgress) {
    const response = await apiFetch('/files/transfer', {
        method: 'POST',
        body: JSON.stringify({from, to, names, mode}),
    })
    if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.error || `Something went wrong (HTTP ${response.status})`)
    }

    // One JSON object per line: {total}, {done}..., then {ok} or {error}.
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let total = null
    let result = null
    while (true) {
        const {done, value} = await reader.read()
        if (done) break
        buffer += decoder.decode(value, {stream: true})
        let newline
        while ((newline = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, newline).trim()
            buffer = buffer.slice(newline + 1)
            if (!line) continue
            const message = JSON.parse(line)
            if ('total' in message) {
                total = message.total
                onProgress?.(0, total)
            }
            if ('done' in message) onProgress?.(message.done, total)
            if (message.ok || message.error) result = message
        }
    }

    if (!result) throw new Error('The connection dropped before it finished.')
    if (result.error) {
        const reason = result.loginFailed && result.output !== undefined ? sshLoginError(result.output, result.exitCode) : null
        const error = new Error(reason || result.error)
        error.loginFailed = !!result.loginFailed
        error.side = result.side
        throw error
    }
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
