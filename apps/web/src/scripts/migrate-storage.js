// Carrier used to be called Outpost. Moves what this browser saved under
// "outpost-…" keys (sign-in, theme, tiles) to "carrier-…". Must run before
// anything reads localStorage, so main.jsx calls it first.
const OLD_PREFIX = 'outpost-'

export function migrateStorage() {
    for (const oldKey of Object.keys(localStorage).filter(key => key.startsWith(OLD_PREFIX))) {
        const newKey = `carrier-${oldKey.slice(OLD_PREFIX.length)}`
        if (localStorage.getItem(newKey) === null) localStorage.setItem(newKey, localStorage.getItem(oldKey))
        localStorage.removeItem(oldKey)
    }
}
