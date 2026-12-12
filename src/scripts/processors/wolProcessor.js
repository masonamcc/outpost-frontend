import {normalizeMac} from '../wol-scripts.js'

// KEY=VALUE lines -> {KEY: VALUE}. Later lines win.
function keyValues(output, prefix) {
    const values = {}
    for (const line of String(output || '').split('\n')) {
        const match = line.trim().match(/^([A-Z_]+)=(.*)$/)
        if (match && match[1].startsWith(prefix)) values[match[1]] = match[2].trim()
    }
    return values
}

function exitCode(output) {
    const match = String(output || '').match(/\[exit code: (\d+)\]\s*$/)
    return match ? Number(match[1]) : null
}

// Why an SSH + sudo attempt never got as far as running the script.
function connectionError(output, code) {
    const text = String(output || '')
    if (/incorrect password attempt|Sorry, try again|no password was provided|a password is required/i.test(text)) {
        return "sudo didn't accept the password. Use an admin user's password, or log in as root."
    }
    if (/not in the sudoers|not allowed to (run|execute)|may not run sudo/i.test(text)) {
        return "That user isn't allowed to use sudo. Log in as root or an admin user."
    }
    if (/sudo: (command )?not found/i.test(text)) {
        return "sudo isn't installed on that machine. Log in as root instead."
    }
    if (code === 5 || /Permission denied/i.test(text)) return 'Wrong username or password.'
    if (/HOST IDENTIFICATION HAS CHANGED|Host key verification failed/i.test(text)) {
        return "This machine's SSH key has changed since the server last connected to it. If that's expected, run ssh-keygen -R <ip> on the Outpost server and try again."
    }
    if (/Connection refused/i.test(text)) return "SSH isn't running on that machine (connection refused)."
    if (/timed out|No route to host|Host is unreachable|Network is unreachable/i.test(text)) {
        return "Couldn't reach it. It needs to be turned on and on the network to check it."
    }
    if (/sshpass: (command )?not found/i.test(text)) return "sshpass isn't installed on the Outpost server."
    return "Couldn't check it. See the terminal for details."
}

// Output of wolCommand -> what the device's network card says about Wake-on-LAN.
// status: 'on' | 'off' | 'unsupported' | 'unknown'
// persistent: true when something turns it back on at boot.
export function processWolResult(output) {
    const v = keyValues(output, 'WOL_')
    const code = exitCode(output)

    if (!('WOL_IFACE' in v)) {
        return {error: v.WOL_ERROR || connectionError(output, code)}
    }

    const supports = v.WOL_SUPPORTS || ''
    const state = v.WOL_STATE || ''
    const ethtoolMissing = v.WOL_ETHTOOL === 'missing'

    let status = 'unknown'
    if (!ethtoolMissing) {
        // ethtool runs as root, so no "Supports Wake-on" line means the card has none.
        if (!supports.includes('g')) status = 'unsupported'
        else if (state.includes('g')) status = 'on'
        else if (state) status = 'off'
    }

    return {
        host: v.WOL_HOST || '',
        iface: v.WOL_IFACE,
        mac: normalizeMac(v.WOL_MAC),
        wireless: v.WOL_WIRELESS === '1',
        ethtoolMissing,
        supports,
        state,
        status,
        persist: v.WOL_PERSIST || 'none',
        persistent: !!v.WOL_PERSIST && v.WOL_PERSIST !== 'none',
        note: v.WOL_NOTE || '',
        error: v.WOL_ERROR || '',
    }
}

// Output of wakeCommand.
export function processWakeResult(output) {
    const v = keyValues(output, 'WAKE_')
    if (v.WAKE_SENT) return {sent: true, to: v.WAKE_SENT.split(',')}
    return {sent: false, error: v.WAKE_ERROR || "Couldn't send the wake packet. See the terminal for details."}
}

// Output of deviceStatusCommand -> {ip: {online, mac}}.
export function processDeviceStatus(output) {
    const result = {}
    for (const line of String(output || '').split('\n')) {
        const match = line.trim().match(/^STATUS=([^|]+)\|(up|down)\|(.*)$/)
        if (match) result[match[1]] = {online: match[2] === 'up', mac: normalizeMac(match[3])}
    }
    return result
}
