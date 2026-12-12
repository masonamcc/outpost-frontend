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
    mount: 'mount',
    updates: 'updates',
}

// True if the user has any one of `features`.
export function can(user, ...features) {
    if (!user) return false
    if (user.isAdmin) return true
    return features.some(f => user.permissions?.includes(f))
}
