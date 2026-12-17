import {apiFetch} from './api.js'

// Key-value storage on the backend (/store, SQLite). Signed-in users only.

export async function save(key, value) {
    const res = await apiFetch(`/store/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: JSON.stringify({ value }),
    });
    if (!res.ok) throw new Error(`save ${key}: ${res.status}`);
}

export async function load(key, fallback = null) {
    const res = await apiFetch(`/store/${encodeURIComponent(key)}`);
    if (res.status === 404) return fallback;
    if (!res.ok) throw new Error(`load ${key}: ${res.status}`);
    const data = await res.json();
    return data.value;
}

export async function remove(key) {
    await apiFetch(`/store/${encodeURIComponent(key)}`, { method: 'DELETE' });
}
