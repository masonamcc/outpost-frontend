// Feature checks for the signed-in user. These only decide what the UI shows;
// the backend checks the same permissions before running anything.

// Feature keys, matching the backend's access.js.
export const FEATURES = {
    dashboard: 'dashboard',
    discover: 'discover',
    wake: 'wake',
    wol: 'wol',
    servers: 'servers',
    ssh: 'ssh',
    scripts: 'scripts',
    scriptsEdit: 'scriptsEdit',
    files: 'files',
    filesWrite: 'filesWrite',
    mount: 'mount',
    updates: 'updates',
}

// False when the user's groups only give them some of the saved servers
// (then only an admin can add new ones).
export function hasAllServers(user) {
    return !!user && (user.isAdmin || user.allServers !== false)
}

// Features behind the Servers page's tiles; any one of them shows the page.
// 'mount' is left out while the Mount NAS tool is hidden.
const SERVER_FEATURES = ['servers', 'ssh', 'files', 'wake', 'wol']

export function canSeeServers(user) {
    return can(user, ...SERVER_FEATURES)
}

// True if the user has any one of `features`.
export function can(user, ...features) {
    if (!user) return false
    if (user.isAdmin) return true
    return features.some(f => user.permissions?.includes(f))
}
