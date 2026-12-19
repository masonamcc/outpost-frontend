import {can, canSeeServers} from "./access.js";

// Everything that can be pinned to Home as a tile. Each shortcut either opens
// a page (`to`) or a screen inside Home (`screen`); 'quick' is the QUICK tile.
// `allowed(user)` hides shortcuts the user's groups don't include.
export const SHORTCUTS = [
    {id: 'quick', label: 'Quick', description: 'Quick actions',
        allowed: () => true},
    {id: 'discover', label: 'Discover', screen: 'discover', description: 'Scan your network',
        allowed: (user) => can(user, 'discover')},
    {id: 'servers', label: 'Servers', to: '/servers', description: 'All server tools',
        allowed: canSeeServers},
    {id: 'savedServers', label: 'My Servers', to: '/servers?view=servers', description: 'Saved servers, SSH, ping',
        allowed: (user) => can(user, 'servers', 'ssh')},
    {id: 'files', label: 'Files', to: '/servers?view=files', description: 'Browse saved servers',
        allowed: (user) => can(user, 'files')},
    {id: 'wake', label: 'Wake', to: '/servers?view=wake', description: 'Wake-on-LAN',
        allowed: (user) => can(user, 'wake', 'wol')},
    // Hidden until the Mount NAS tool is ready.
    // {id: 'mount', label: 'Mount NAS', to: '/servers?view=mount', description: 'Mount a network share',
    //     allowed: (user) => can(user, 'mount')},
    {id: 'scripts', label: 'Scripts', to: '/scripts', description: 'Run saved scripts',
        allowed: (user) => can(user, 'scripts', 'scriptsEdit')},
    {id: 'access', label: 'Server access', to: '/servers?view=access', description: 'Who can use which servers',
        allowed: (user) => !!user?.isAdmin},
    {id: 'settings', label: 'Settings', to: '/settings', description: 'Account and appearance',
        allowed: () => true},
    {id: 'help', label: 'Help', screen: 'help', description: 'Setup guides',
        allowed: () => true},
]

export const DEFAULT_TILES = ['discover', 'quick', 'servers', 'wake', 'scripts', 'help']

const byId = Object.fromEntries(SHORTCUTS.map(s => [s.id, s]))
export const shortcut = (id) => byId[id]

// The tile list is kept per user, in this browser.
const storageKey = (user) => `carrier-home-tiles:${user?.username || ''}`

export function loadTiles(user) {
    try {
        const saved = JSON.parse(localStorage.getItem(storageKey(user)))
        if (Array.isArray(saved)) return saved.filter(id => byId[id])
    } catch { /* fall back to the defaults */ }
    return DEFAULT_TILES
}

export function saveTiles(user, ids) {
    localStorage.setItem(storageKey(user), JSON.stringify(ids))
}

export function resetTiles(user) {
    localStorage.removeItem(storageKey(user))
    return DEFAULT_TILES
}
